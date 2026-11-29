import { Router, type RequestHandler } from "express";
import session from "express-session";
import rateLimit from "express-rate-limit";
import argon2 from "argon2";
import type sql from "mssql";
import { z } from "zod";
import { audit, HttpError, query, transaction } from "./db.js";
import { id, role, type Role } from "./input.js";

type User = { id: number; username: string; role: Role; active: boolean };
declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}
declare module "express-session" {
  interface SessionData {
    userId?: number;
    authVersion?: number;
  }
}

const rank = { Viewer: 0, Editor: 1, Admin: 2 };
export const permit =
  (role: Role): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, "יש להתחבר למערכת"));
    if (rank[req.user.role] < rank[role])
      return next(new HttpError(403, "אין הרשאה"));
    next();
  };

export const username = z.string().trim().min(1).max(100);
export const password = z.string().min(12).max(128);
const lifetime = 8 * 60 * 60 * 1000;
const cookieName = "projecthub.sid";

class SqlSessions extends session.Store {
  constructor(private pool: sql.ConnectionPool) {
    super();
  }

  get(
    sid: string,
    done: (error: unknown, data?: session.SessionData | null) => void,
  ) {
    void query<{ payload: string }>(
      this.pool,
      "SELECT payload FROM dbo.Sessions WHERE sid=@sid AND expiresAt>SYSUTCDATETIME()",
      { sid },
    )
      .then(({ recordset }) =>
        recordset[0]
          ? (JSON.parse(recordset[0].payload) as session.SessionData)
          : null,
      )
      .then((data) => done(null, data), done);
  }

  set(
    sid: string,
    data: session.SessionData,
    done?: (error?: unknown) => void,
  ) {
    void transaction(this.pool, async (tx) => {
      await query(
        tx,
        `DELETE dbo.Sessions WHERE expiresAt<=SYSUTCDATETIME();
        IF EXISTS (SELECT 1 FROM dbo.Sessions WITH (UPDLOCK,HOLDLOCK) WHERE sid=@sid)
          UPDATE dbo.Sessions SET payload=@payload WHERE sid=@sid;
        ELSE
          INSERT dbo.Sessions(sid,payload,expiresAt,userId)
          VALUES (@sid,@payload,DATEADD(second,@seconds,SYSUTCDATETIME()),@userId);`,
        {
          sid,
          payload: JSON.stringify(data),
          seconds: lifetime / 1000,
          userId: data.userId ?? null,
        },
      );
    }).then(
      () => done?.(),
      (error) => done?.(error),
    );
  }

  destroy(sid: string, done?: (error?: unknown) => void) {
    void query(this.pool, "DELETE dbo.Sessions WHERE sid=@sid", { sid }).then(
      () => done?.(),
      (error) => done?.(error),
    );
  }
}

const publicFields = "id,username,role,active";

export async function auth(pool: sql.ConnectionPool) {
  const routes = Router();
  const secret = process.env.SESSION_SECRET;
  const origin = process.env.APP_ORIGIN;
  const secure = process.env.NODE_ENV === "production";
  if (
    !secret ||
    secret.length < 32 ||
    !origin ||
    (secure && !origin.startsWith("https://"))
  ) {
    throw new Error(
      "Configure APP_ORIGIN and SESSION_SECRET (at least 32 characters). Production requires HTTPS.",
    );
  }
  const fakeHash = await argon2.hash(crypto.randomUUID());

  routes.use((req, _res, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.get("origin") !== origin
    ) {
      return next(new HttpError(403, "מקור הבקשה אינו מורשה"));
    }
    next();
  });
  routes.use(
    session({
      name: cookieName,
      secret,
      store: new SqlSessions(pool),
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, secure, sameSite: "lax", maxAge: lifetime },
    }),
  );
  routes.use(async (req, _res, next) => {
    if (req.session.userId) {
      const {
        recordset: [user],
      } = await query<User>(
        pool,
        `SELECT ${publicFields} FROM dbo.Users WHERE id=@id AND active=1 AND authVersion=@authVersion`,
        { id: req.session.userId, authVersion: req.session.authVersion ?? -1 },
      );
      req.user = user;
    }
    next();
  });
  routes.get("/auth/me", (req, res) => {
    res.json(req.user ?? null);
  });
  routes.post(
    "/auth/login",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 15,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (_req, res) => {
        res
          .status(429)
          .json({ message: "יותר מדי ניסיונות התחברות. נסו שוב מאוחר יותר." });
      },
    }),
    async (req, res) => {
      const input = z
        .object({ username, password: z.string().min(1).max(128) })
        .parse(req.body);
      const {
        recordset: [user],
      } = await query<User & { passwordHash: string; authVersion: number }>(
        pool,
        `SELECT ${publicFields},passwordHash,authVersion FROM dbo.Users WHERE username=@username`,
        { username: input.username },
      );
      const valid = await argon2.verify(
        user?.passwordHash ?? fakeHash,
        input.password,
      );
      if (!valid || !user?.active)
        throw new HttpError(401, "שם המשתמש או הסיסמה שגויים");
      await new Promise<void>((resolve, reject) =>
        req.session.regenerate((err) => (err ? reject(err) : resolve())),
      );
      req.session.userId = user.id;
      req.session.authVersion = user.authVersion;
      await new Promise<void>((resolve, reject) =>
        req.session.save((err) => (err ? reject(err) : resolve())),
      );
      res.json({
        id: user.id,
        username: user.username,
        role: user.role,
        active: user.active,
      });
    },
  );
  routes.post("/auth/logout", async (req, res) => {
    await new Promise<void>((resolve, reject) =>
      req.session.destroy((err) => (err ? reject(err) : resolve())),
    );
    res
      .clearCookie(cookieName, { httpOnly: true, secure, sameSite: "lax" })
      .sendStatus(204);
  });

  routes.get("/users", permit("Admin"), async (_req, res) => {
    const result = await query<User>(
      pool,
      `SELECT ${publicFields} FROM dbo.Users ORDER BY username`,
    );
    res.json(result.recordset);
  });
  routes.post("/users", permit("Admin"), async (req, res) => {
    const input = z.object({ username, password, role }).parse(req.body);
    const passwordHash = await argon2.hash(input.password);
    await transaction(pool, async (tx) => {
      const result = await query<{ id: number }>(
        tx,
        "INSERT dbo.Users(username,passwordHash,role) OUTPUT inserted.id VALUES (@username,@passwordHash,@role)",
        { username: input.username, role: input.role, passwordHash },
      );
      await audit(tx, req.user!.id, "user.create", result.recordset[0].id);
    });
    res.status(201).end();
  });
  routes.patch("/users/:id", permit("Admin"), async (req, res) => {
    const userId = id.parse(req.params.id);
    const input = z
      .object({ role, active: z.boolean(), password: password.optional() })
      .parse(req.body);
    const passwordHash = input.password
      ? await argon2.hash(input.password)
      : null;
    await transaction(pool, async (tx) => {
      await query(
        tx,
        `DECLARE @lock int;
        EXEC @lock=sys.sp_getapplock @Resource=N'ProjectHub.Users', @LockMode='Exclusive', @LockTimeout=5000;
        IF @lock<0 THROW 50001, 'Could not acquire user management lock', 1;`,
      );
      const {
        recordset: [actor],
      } = await query<User>(
        tx,
        `SELECT ${publicFields} FROM dbo.Users WHERE id=@id`,
        { id: req.user!.id },
      );
      if (!actor?.active || actor.role !== "Admin")
        throw new HttpError(403, "אין הרשאה");
      const result = await query(
        tx,
        `UPDATE dbo.Users SET role=@role,active=@active,authVersion=authVersion+1,
        passwordHash=COALESCE(@passwordHash,passwordHash) WHERE id=@userId`,
        {
          userId,
          role: input.role,
          active: input.active,
          passwordHash,
        },
      );
      if (!result.rowsAffected[0]) throw new HttpError(404, "המשתמש לא נמצא");
      const admins = await query(
        tx,
        "SELECT TOP 1 id FROM dbo.Users WHERE active=1 AND role='Admin'",
      );
      if (!admins.recordset.length)
        throw new HttpError(409, "נדרש לפחות מנהל פעיל אחד");
      await query(tx, "DELETE dbo.Sessions WHERE userId=@userId", { userId });
      await audit(tx, req.user!.id, "user.update", userId);
    });
    res.sendStatus(204);
  });
  return routes;
}
