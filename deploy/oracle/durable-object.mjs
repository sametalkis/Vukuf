// Minimal runtime compatibility for the existing Vukuf SQLite vault.
// The production Cloudflare module is not edited.
export class DurableObject {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
}
