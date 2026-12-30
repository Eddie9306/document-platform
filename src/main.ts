import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { NextFunction, Request, Response, static as serve } from "express";
import { join } from "node:path";
import "reflect-metadata";
import { rateLimit } from "express-rate-limit";

import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();
  app.setBaseViewsDir(join(process.cwd(), "views"));
  app.setViewEngine("ejs");
  app.useStaticAssets(join(process.cwd(), "public"));
  const vendor: Record<string, string> = {
    htmx: "htmx.org/dist",
    alpine: "alpinejs/dist",
    chart: "chart.js/dist",
    pdf: "pdfjs-dist/build",
    icons: "lucide/icons",
    fonts: "@fontsource-variable/inter/files",
  };
  for (const [name, dir] of Object.entries(vendor))
    app.use(
      "/vendor/" + name,
      serve(join(process.cwd(), "node_modules", dir), { index: false }),
    );
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "strict-origin",
      "X-Content-Type-Options": "nosniff",
    });
    res.vary("HX-Request");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (!req.headers.origin ||
        (req.headers.origin !== "http://" + req.get("host") &&
          req.headers.origin !== "https://" + req.get("host")))
    )
      return res.sendStatus(403);
    next();
  });
  app.use(
    [
      "/login",
      "/register",
      "/forgot-password",
      "/reset-password",
      "/app/:workspace/settings/security",
    ],
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      skip: (req) => req.method !== "POST",
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: "Too many attempts. Please try again later.",
    }),
  );
  app.use(
    ["/app/:workspace/invitations", "/app/:workspace/links/:id/email"],
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      skip: (req) => req.method !== "POST" || req.path !== "/",
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: "Too many email requests. Please try again later.",
    }),
  );
  for (const routes of [
    [
      "/view/:token/access",
      "/room/:id/access",
      "/app/:workspace/rooms/:id/invitations",
    ],
    ["/request/:token/access"],
  ]) {
    app.use(
      routes,
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 30,
        skip: (req) => req.method !== "POST",
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: "Too many access attempts. Please try again later.",
      }),
    );
  }
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void bootstrap();
