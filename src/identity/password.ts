import { hash } from "@node-rs/argon2";

export function hashPassword(password: string | Buffer) {
  return hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}
