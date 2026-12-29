export interface BrawlInput {
  left: boolean; right: boolean; jump: boolean; crouch: boolean; attack: boolean; guard: boolean; wave: boolean
}
export interface BrawlFighter {
  id: number; name: string; slot: number; ready: boolean; connected: boolean; left: boolean
  x: number; y: number; vx: number; vy: number; facing: number; crouching: boolean; grounded: boolean
  hp: number; lives: number; kos: number; attack_until: number; hit_until: number
  attack_pose?: 'punch' | 'high_wave' | 'low_wave'; attack_facing?: number; empty_until?: number
  stamina: number; stamina_ready_at: number; guard_until: number; guard_hit_until: number
  respawn_at: number; protected_until: number; controller: string
}
export interface BrawlImpact {
  kind: 'punch' | 'wave'; source: number; target: number; dir: number; blocked: boolean
  x: number; y: number; at: number; until: number
}
export interface BrawlRoom {
  id: number; name: string; owner_id: number; phase: 'lobby' | 'countdown' | 'running' | 'finished'
  round: number; seq: number; server_time: number; stamina_recharge_ms: number; start_at: number; end_at: number
  winners: number[]; players: BrawlFighter[]; platforms: { x: number; y: number; w: number }[]
  waves: { id: number; owner: number; x: number; y: number; facing: number }[]
  impacts?: BrawlImpact[]
}
export interface BrawlSummary {
  id: number; name: string; phase: BrawlRoom['phase']; count: number; joined: boolean; owner_id: number
}
export const brawlPhases: Record<BrawlRoom['phase'], string> = {
  lobby: '等待入场', countdown: '即将开战', running: '对战中', finished: '本局结束',
}
export const neutralBrawlInput = (): BrawlInput => ({ left: false, right: false, jump: false, crouch: false, attack: false, guard: false, wave: false })
