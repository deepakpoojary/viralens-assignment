import { Router } from "express";
import { rateLimit } from "../auth";
import { login, signup } from "../controllers/auth.controller";

const router = Router();
const authLimit = rateLimit(20, 60_000);

router.post("/signup", authLimit, signup);
router.post("/login", authLimit, login);

export default router;
