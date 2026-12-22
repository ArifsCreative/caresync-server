import { Router } from "express";
import { getSession, login, logout, register } from "./auth.controller.js";
import { completeGoogleSignup, finishGoogleLogin, startGoogleLogin } from "./google.controller.js";

export const authRouter = Router();

authRouter.post("/register", register);
authRouter.post("/login", login);
authRouter.post("/logout", logout);
authRouter.get("/session", getSession);

authRouter.get("/google", startGoogleLogin);
authRouter.get("/google/callback", finishGoogleLogin);
authRouter.post("/google/complete", completeGoogleSignup);
