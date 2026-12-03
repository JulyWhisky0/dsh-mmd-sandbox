import { registerWeb } from './web/server.mjs'
import { registerTools } from './tools.mjs'
import { registerSkills } from './skills.mjs'

export const name = 'dsh-mmd-sandbox'
export const inject = ['webServer', 'tools', 'skills']

export function apply(ctx, config) {
  const web = registerWeb(ctx, config)
  registerTools(ctx, config, { web })
  registerSkills(ctx)
}
