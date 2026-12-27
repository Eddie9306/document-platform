import { BadRequestException } from "@nestjs/common";

export function field(value: unknown, label: string, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new BadRequestException("Enter a valid " + label + ".");
  return value.trim();
}
