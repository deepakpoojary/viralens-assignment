import crypto from "node:crypto";
import fs from "node:fs";

// Creates .env from .env.example with a freshly generated JWT_SECRET. Never prints the secret.
if (!fs.existsSync(".env")) {
  const example = fs.readFileSync(".env.example", "utf8");
  const secret = crypto.randomBytes(48).toString("hex");
  fs.writeFileSync(".env", example.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`));
  console.log("Created .env with a generated JWT_SECRET.");
}
