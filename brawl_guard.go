package main

func (p *brawlFighter) resetGuard(stamina int) {
	p.Stamina = stamina
	p.StaminaReadyAt, p.GuardUntil, p.GuardHitUntil = 0, 0, 0
}

func (p *brawlFighter) stepGuard(now int64) {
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
	press := p.guardQueued
	p.guardQueued = false
	if !press || p.Stamina == 0 || now < p.GuardUntil || now < p.GuardHitUntil || now < p.HitUntil || now < p.AttackUntil {
		return
	}
	p.Stamina--
	if p.StaminaReadyAt == 0 {
		p.StaminaReadyAt = now + brawlRechargeMS
	}
	p.GuardUntil, p.Protected = now+brawlGuardMS, 0
}

func (defender *brawlFighter) counter(attacker *brawlFighter, now int64) {
	away := -attacker.Facing // overlapping fighters still separate
	if attacker.X < defender.X {
		away = -1
	} else if attacker.X > defender.X {
		away = 1
	}
	defender.Facing = away
	defender.GuardUntil, defender.GuardHitUntil = 0, now+240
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
