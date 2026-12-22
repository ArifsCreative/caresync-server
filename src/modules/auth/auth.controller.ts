import type { RequestHandler } from "express";
import { toPublicUser } from "../users/user.model.js";
import { loginSchema, registerSchema } from "./auth.schema.js";
import { findSessionUser, loginUser, registerUser } from "./auth.service.js";
import { endSession, SESSION_COOKIE, startSession } from "./auth.tokens.js";

export const register: RequestHandler = async (req, res) => {
  const user = await registerUser(registerSchema.parse(req.body), req.ip ?? "unknown");
  await startSession(res, user.id);
  res.status(201).json({ success: true, message: "Your account is ready.", data: { user: toPublicUser(user) } });
};

export const login: RequestHandler = async (req, res) => {
  const user = await loginUser(loginSchema.parse(req.body), req.ip ?? "unknown");
  await startSession(res, user.id);
  res.json({ success: true, message: `Welcome back, ${user.name}.`, data: { user: toPublicUser(user) } });
};

export const logout: RequestHandler = (_req, res) => {
  endSession(res);
  res.json({ success: true, message: "You are logged out." });
};

/** Tells the website who is logged in. A visitor gets null instead of an error. */
export const getSession: RequestHandler = async (req, res) => {
  const user = await findSessionUser(req.cookies[SESSION_COOKIE]);
  const active = user?.status === "active" ? user : null;
  res.json({ success: true, message: "OK", data: { user: active && toPublicUser(active) } });
};
