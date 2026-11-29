import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { connect, HttpError } from "./db.js";
import { auth } from "./auth.js";
import { projects } from "./projects.js";

const pool = await connect();
const app = express();
if (process.env.NODE_ENV === "production") app.set("trust proxy", "loopback");
app.use(helmet());
app.use(
  "/api",
  (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  },
  express.json({ limit: "512kb" }),
  await auth(pool),
  projects(pool),
);
app.use("/api", (_req, res) => {
  res.status(404).json({ message: "הנתיב לא נמצא" });
});

const client = fileURLToPath(new URL("../client/", import.meta.url));
if (process.env.NODE_ENV === "production") app.use(express.static(client));

const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ message: error.message });
  } else if (error instanceof ZodError) {
    res
      .status(400)
      .json({
        message: "יש לבדוק את הערכים שהוזנו",
        fields: error.issues.map((issue) => issue.path.join(".")),
      });
  } else if (error.number === 2601 || error.number === 2627) {
    res.status(409).json({ message: "הרשומה כבר קיימת" });
  } else if (
    error.type === "entity.too.large" ||
    error.type === "entity.parse.failed"
  ) {
    res
      .status(error.status)
      .json({ message: "מבנה הבקשה או גודלה אינם תקינים" });
  } else {
    console.error("Request failed", {
      name: error.name,
      code: error.code,
      number: error.number,
    });
    res.status(500).json({ message: "אירעה תקלה בשרת" });
  }
};
app.use(errors);
app.listen(Number(process.env.PORT || 3000), "127.0.0.1");
