import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { NextFunction, Request, Response, static as serve } from "express";
import { join } from "node:path";
import "reflect-metadata";
import { DemoService } from "./demo.service";
import { PublicController } from "./public.controller";
import { WorkspaceController } from "./workspace.controller";

@Module({ providers: [DemoService], exports: [DemoService] })
class DemoDataModule {}

@Module({ imports: [DemoDataModule], controllers: [WorkspaceController] })
class WorkspaceModule {}

@Module({ imports: [DemoDataModule], controllers: [PublicController] })
class PublicModule {}

@Module({ imports: [WorkspaceModule, PublicModule] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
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
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void bootstrap();
