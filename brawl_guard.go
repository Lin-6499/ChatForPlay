package main

const (
	brawlGuardKey = 'K'
	brawlWaveKey  = 'L'
	brawlBufferMS = 100
)

type brawlBufferedSkill struct {
	key      byte
	deadline int64
}

func (p *brawlFighter) resetGuard(stamina int) {
	p.Stamina = stamina
	p.StaminaReadyAt, p.GuardUntil, p.GuardHitUntil, p.EmptyUntil = 0, 0, 0, 0
}

func (p *brawlFighter) recharge(now int64) {
	// Recharge sequentially from the first missing charge. Spending another
	// charge does not restart the one already filling.
	for p.StaminaReadyAt > 0 && now >= p.StaminaReadyAt {
		p.Stamina++
		if p.Stamina == brawlMaxStamina {
			p.StaminaReadyAt = 0
		} else {
			p.StaminaReadyAt += brawlRechargeMS
		}
	}
}

func (p *brawlFighter) queueSkill(key byte, now int64) {
	// Sample stock on the button edge, not the next tick: an empty press
	// just before recharge is feedback, never permission to spend later.
	p.recharge(now)
	if p.Stamina == 0 {
		p.pending = brawlBufferedSkill{}
		p.EmptyUntil = now + 300
		return
	}
	p.pending = brawlBufferedSkill{key, now + brawlBufferMS}
}

func (p *brawlFighter) takeSkill(key byte, now int64) bool {
	if p.pending.key != key {
		return false
	}
	ready := max(p.HitUntil, p.GuardUntil, p.AttackUntil)
	if key == brawlWaveKey {
		ready = max(ready, p.cooldown)
	}
	// Readiness must fall inside the actual 100 ms window. If it falls
	// between ticks, dispatch on the first simulation step after it.
	const tickMS = (1000 + brawlHz - 1) / brawlHz
	if ready > p.pending.deadline || (now > p.pending.deadline && now-ready > tickMS) || p.Stamina == 0 {
		p.pending = brawlBufferedSkill{}
		return false
	}
	if now < ready {
		return false
	}
	p.pending = brawlBufferedSkill{}
	return true
}

func (p *brawlFighter) stepGuard(now int64) {
	p.recharge(now)
	if !p.takeSkill(brawlGuardKey, now) {
		return
	}
	p.spendStamina(now)
	p.GuardUntil, p.Protected = now+brawlGuardMS, 0
}

func (p *brawlFighter) spendStamina(now int64) {
	p.Stamina--
	p.EmptyUntil = 0
	if p.StaminaReadyAt == 0 {
		p.StaminaReadyAt = now + brawlRechargeMS
	}
}

func (defender *brawlFighter) counter(attacker *brawlFighter, now int64) {
	away := -attacker.Facing // overlapping fighters still separate
	if attacker.X < defender.X {
		away = -1
	} else if attacker.X > defender.X {
		away = 1
	}
	defender.GuardHitUntil = min(defender.GuardUntil, now+240)
	attacker.AttackUntil = 0
	attacker.HitUntil, attacker.VX, attacker.VY = now+240, float64(away)*420, -145
	// Both costs belong to this contact, even if one of them is a final KO.
	attacker.takeDamage(brawlCounterHP, defender, now)
	defender.takeDamage(brawlChipHP, attacker, now)
}

func (p *brawlFighter) takeDamage(amount int, source *brawlFighter, now int64) {
	if p.Lives <= 0 || p.RespawnAt > 0 || p.Left {
		return
	}
	p.HP -= amount
	if p.HP > 0 {
		return
	}
	p.HP = 0
	p.Lives--
	source.KOs++
	p.neutral()
	p.resetGuard(0)
	if p.Lives > 0 {
		p.RespawnAt = now + 1000
	}
}
