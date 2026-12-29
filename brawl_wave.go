package main

import "math"

const (
	brawlWaveSpeed  = 540
	brawlWaveHP     = 18
	brawlWaveChipHP = 4
)

type brawlWave struct {
	ID     uint64  `json:"id"`
	Owner  int64   `json:"owner"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Facing int     `json:"facing"`
}

func (g *brawlRoom) launchWave(p *brawlFighter, now int64) {
	p.spendStamina(now)
	pose := "high_wave"
	if p.Crouching {
		pose = "low_wave"
	}
	p.beginAttack(pose, now, 450)
	g.nextWaveID++
	g.Waves = append(g.Waves, brawlWave{g.nextWaveID, p.ID, p.X, p.strikeY(), p.Facing})
}

func (g *brawlRoom) stepWaves(now int64) {
	remaining := g.Waves[:0]
	for _, w := range g.Waves {
		source := g.player(w.Owner)
		if source == nil || source.Left {
			continue
		}
		// Sweep the tip across the whole step. Hit the first body along the
		// flight path (seat breaks exact ties), regardless of room join order.
		const reach = 18.0
		var target *brawlFighter
		nearest := math.Inf(1)
		for _, p := range g.Players {
			if p == source || p.Left || p.Lives <= 0 || p.RespawnAt > 0 || now < p.Protected {
				continue
			}
			height := 74.0
			if p.Crouching {
				height = 34
			}
			if w.Y < p.Y-height-5 || w.Y > p.Y+5 {
				continue
			}
			d := (p.X - w.X) * float64(w.Facing)
			if d < -reach || d > brawlWaveSpeed*brawlStep+reach {
				continue
			}
			d = math.Max(0, d-reach)
			if target == nil || d < nearest || (d == nearest && p.Slot < target.Slot) {
				target, nearest = p, d
			}
		}
		if target != nil {
			blocked := now < target.GuardUntil
			g.contact("wave", source, target, w.Facing, w.Y, blocked, now)
			if blocked {
				target.GuardHitUntil = min(target.GuardUntil, now+240)
				target.takeDamage(brawlWaveChipHP, source, now)
			} else {
				target.lightPush(now, source.ID, w.Facing, brawlWavePush)
				target.takeDamage(brawlWaveHP, source, now)
			}
			continue
		}
		w.X += float64(w.Facing) * brawlWaveSpeed * brawlStep
		if w.X >= 0 && w.X <= brawlWidth {
			remaining = append(remaining, w)
		}
	}
	g.Waves = remaining
}
