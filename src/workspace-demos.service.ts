import { Injectable, NotFoundException } from "@nestjs/common";
import { DemoService } from "./demo.service";

@Injectable()
export class WorkspaceDemos {
  private readonly workspaces = new Map<string, DemoService>();
  private readonly publicSample = new DemoService();
  forWorkspace(id: string) {
    let store = this.workspaces.get(id);
    if (!store) {
      store = new DemoService(false);
      this.workspaces.set(id, store);
    }
    return store;
  }
  forToken(token: string) {
    if (token === "northline-preview") return this.publicSample;
    for (const store of this.workspaces.values()) {
      if (store.links.some((link) => link.token === token)) return store;
    }
    throw new NotFoundException();
  }
}
