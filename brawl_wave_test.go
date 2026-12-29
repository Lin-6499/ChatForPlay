package main

import "testing"

func TestBrawlWaveFlightAndGuard(t *testing.T) {
	const start int64 = 10000
	for _, guarded := range []bool{false, true} {
		for _, facing := range []int{-1, 1} {
			g := testBrawlRoom(start)
			a, d := g.Players[0], g.Players[1]
			a.X, a.Facing, d.Facing = 480, facing, facing // projectile approaches defender's back
			d.X = a.X + float64(facing)*180
			originalX := d.X
			a.buttons(brawlInput{Wave: true}, start)
			a.buttons(brawlInput{}, start)
			g.tick(start)
			if len(g.Waves) != 1 || d.HP != 100 || a.Stamina != 2 || a.StaminaReadyAt != start+4000 {
				t.Fatal("tap must spend one charge and create a travelling wave")
			}
			view := g.view(start)
			if guarded {
				d.buttons(brawlInput{Guard: true}, start+33)
			}
			for i := int64(1); i <= 12; i++ {
				g.tick(start + i*33)
			}
			want := 100 - brawlWaveHP
			if guarded {
				want = 100 - brawlWaveChipHP
			}
			if d.HP != want || a.HP != 100 || a.X != 480 || a.HitUntil != 0 || len(g.Waves) != 0 {
				t.Fatal("incorrect impact, duplicate hit or reflection", facing, guarded, a, d)
			}
			for i := int64(13); i <= 20; i++ {
				g.tick(start + i*33)
			}
			travel := (d.X - originalX) * float64(facing)
			if (guarded && travel != 0) || (!guarded && (travel < 10 || travel > 25)) || d.Y != brawlFloor || d.VX != 0 {
				t.Fatal("wave must nudge only an unguarded target along the flight path, then stop", facing, guarded, travel)
			}
			if view.Waves[0].X != 480+float64(facing)*brawlWaveSpeed*brawlStep {
				t.Fatal("published snapshot changed with the room")
			}
		}
	}
}

func TestBrawlWaveSharedFuelAndLifetime(t *testing.T) {
	const start int64 = 10000
	g := testBrawlRoom(start)
	a := g.Players[0]
	a.Stamina = 1
	a.buttons(brawlInput{Wave: true}, start)
	for i := int64(0); i < 150; i++ {
		now := start + i*33
		a.buttons(brawlInput{Wave: true, Guard: i == 20}, now)
		g.tick(now)
		if i == 20 && (a.Stamina != 0 || a.GuardUntil > now) {
			t.Fatal("K cannot spend a charge already spent on L")
		}
	}
	if a.Stamina != 1 || g.nextWaveID != 1 || len(g.Waves) != 0 {
		t.Fatal("holding L cannot auto-fire on recharge")
	}
	a.Facing = -1
	a.buttons(brawlInput{}, start+5100)
	a.buttons(brawlInput{Wave: true}, start+5100)
	for i := int64(0); i < 22; i++ {
		g.tick(start + 5100 + i*33)
	}
	if len(g.Waves) != 0 || a.Stamina != 0 || g.nextWaveID != 2 {
		t.Fatal("released and re-pressed L should fire; an outbound miss must expire")
	}
}

func TestBrawlWaveFirstTargetAndKO(t *testing.T) {
	const now int64 = 10000
	g := testBrawlRoom(now)
	a, far := g.Players[0], g.Players[1]
	near := &brawlFighter{ID: 3, Slot: 2, Connected: true, Lives: 2}
	near.spawn(now - 2000)
	a.X, near.X, far.X, near.HP = 300, 400, 410, 18
	g.Players = append(g.Players, near)
	a.buttons(brawlInput{Wave: true}, now)
	for i := int64(0); i < 10; i++ {
		g.tick(now + i*33)
	}
	if near.Lives != 1 || near.RespawnAt == 0 || a.KOs != 1 || far.HP != 100 {
		t.Fatal("only the first fighter on the path should take the hit")
	}
}
