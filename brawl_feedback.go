package main

// A contact can start and end between two broadcasts (notably a point-blank
// wave). Carry it in several snapshots with a fixed expiry, not as a new
// animation on every packet. There is no client authority over this list.
type brawlImpact struct {
	Kind    string  `json:"kind"`
	Source  int64   `json:"source"`
	Target  int64   `json:"target"`
	Dir     int     `json:"dir"` // direction into the target, independent of either fighter's current facing
	X       float64 `json:"x"`   // target's horizontal centre at contact
	Y       float64 `json:"y"`   // height of contact in the arena
	Blocked bool    `json:"blocked"`
	At      int64   `json:"at"`
	Until   int64   `json:"until"`
}

func (g *brawlRoom) contact(kind string, source, target *brawlFighter, dir int, y float64, blocked bool, now int64) {
	g.Impacts = append(g.Impacts, brawlImpact{Kind: kind, Source: source.ID, Target: target.ID,
		Dir: dir, X: target.X, Y: y, Blocked: blocked, At: now, Until: now + 240})
}

func (p *brawlFighter) beginAttack(pose string, now, cooldown int64) {
	p.AttackPose, p.AttackFacing = pose, p.Facing
	p.cooldown, p.AttackUntil, p.Protected = now+cooldown, now+170, 0
}

func (p *brawlFighter) strikeY() float64 {
	if p.Crouching {
		return p.Y - 20
	}
	return p.Y - 43
}
