import { Transform } from "class-transformer";
import { IsString, Length, Matches, MaxLength } from "class-validator";

export class EmailDto {
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, {
    message: "Enter a valid email address.",
  })
  @MaxLength(254, { message: "Enter a valid email address." })
  email!: string;
}

export class LoginDto extends EmailDto {
  @IsString({ message: "Enter a valid password." })
  @MaxLength(128, { message: "Enter a valid password." })
  password!: string;
}

export class RegisterDto extends EmailDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @Length(1, 100, { message: "Enter a valid name." })
  name!: string;

  @Length(12, 128, { message: "Use a password between 12 and 128 characters." })
  password!: string;
}

export class ResetPasswordDto {
  @Matches(/^[0-9a-f]{64}$/, { message: "This link is invalid or expired." })
  token!: string;

  @Length(12, 128, { message: "Use a password between 12 and 128 characters." })
  password!: string;
}
