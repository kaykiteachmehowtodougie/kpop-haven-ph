import { developmentPickupConfig, pickupEmailHandler } from '../_shared/development-pickup.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void }

const config = developmentPickupConfig((name) => Deno.env.get(name))
Deno.serve(config ? pickupEmailHandler({ ...config, send: async () => 'accepted' })
  : async () => Response.json({ code: 'unconfigured' }, { status: 503 }))
