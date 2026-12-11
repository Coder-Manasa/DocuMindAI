
import { Router } from "express";
import { signup, login } from "../controllers/auth.controller";
import { authRateLimiter } from "../middleware/rate-limit.middleware";

const router = Router();

router.post("/signup", authRateLimiter, signup);
router.post("/login", authRateLimiter, login);

export default router;
