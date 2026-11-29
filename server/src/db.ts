import "dotenv/config";
import sql from "mssql";

type Scope = sql.ConnectionPool | sql.Transaction;
type Parameters = Record<string, string | number | boolean | null | Buffer>;

export async function connect() {
  const { DB_SERVER, DB_DATABASE, DB_USER, DB_PASSWORD } = process.env;
  if (!DB_SERVER || !DB_DATABASE || !DB_USER || !DB_PASSWORD) {
    throw new Error(
      "Set DB_SERVER, DB_DATABASE, DB_USER and DB_PASSWORD in .env",
    );
  }
  return new sql.ConnectionPool({
    server: DB_SERVER,
    port: Number(process.env.DB_PORT || 1433),
    database: DB_DATABASE,
    user: DB_USER,
    password: DB_PASSWORD,
    options: {
      encrypt: process.env.DB_ENCRYPT !== "false",
      trustServerCertificate:
        process.env.DB_TRUST_SERVER_CERTIFICATE === "true",
    },
  }).connect();
}

export function query<T = never>(
  scope: Scope,
  statement: string,
  params: Parameters = {},
) {
  const request = scope.request();
  for (const [name, value] of Object.entries(params))
    request.input(name, value);
  return request.query<T>(statement);
}

export async function transaction<T>(
  pool: sql.ConnectionPool,
  run: (tx: sql.Transaction) => Promise<T>,
) {
  const tx = pool.transaction();
  await tx.begin();
  try {
    const result = await run(tx);
    await tx.commit();
    return result;
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

export function audit(
  tx: sql.Transaction,
  actorId: number,
  action: string,
  entityId: number | null,
) {
  return query(
    tx,
    "INSERT dbo.Audit(actorId, action, entityId) VALUES (@actorId,@action,@entityId)",
    {
      actorId,
      action,
      entityId,
    },
  );
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
