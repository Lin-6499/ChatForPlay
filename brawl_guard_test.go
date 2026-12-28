package main

import "testing"

func TestBrawlGuardStockAndRecharge(t *testing.T) {
	const start int64 = 10000
	g := testBrawlRoom(start)
	p := g.Players[0]
	key := func(ms int64, down bool) { p.buttons(brawlInput{Guard: down}, start+ms) }
	step := func(ms int64) { g.tick(start + ms) }
	key(0, true)
	key(0, false)
	step(0)
	if p.Stamina != 2 || p.GuardUntil != start+450 || p.StaminaReadyAt != start+4000 {
		t.Fatal("a tap costs one charge, including on a miss", p)
	}
	for ms := int64(100); ms <= 1000; ms += 100 {
		key(ms, true)
		step(ms)
	}
	if p.Stamina != 2 {
		t.Fatal("holding K must not re-arm after its original window")
	}
	for _, ms := range []int64{1100, 1700} {
		key(ms, false)
		key(ms, true)
		step(ms)
	}
	if p.Stamina != 0 || p.StaminaReadyAt != start+4000 {
		t.Fatal("three presses exhaust stock without restarting the recharge")
	}
	key(2300, false)
	key(2300, true)
	step(2300)
	if p.GuardUntil > start+2300 {
		t.Fatal("an empty meter cannot guard")
	}
	for _, tc := range []struct {
		ms   int64
		want int
	}{{3999, 0}, {4000, 1}, {7999, 1}, {8000, 2}, {12000, 3}, {20000, 3}} {
		key(tc.ms, true)
		step(tc.ms)
		if p.Stamina != tc.want || p.GuardUntil > start+tc.ms {
			t.Fatalf("at %d ms: expected %d ready charges, no automatic guard; got %+v", tc.ms, tc.want, p)
		}
	}
	if p.StaminaReadyAt != 0 {
		t.Fatal("full meter should have no pending charge")
	}
}

func TestBrawlGuardDamageAndKnockback(t *testing.T) {
	const now int64 = 10000
	for _, facing := range []int{-1, 1} {
		g := testBrawlRoom(now)
		a, d := g.Players[0], g.Players[1]
		d.X = 480
		a.X, a.Facing = d.X-50*float64(facing), facing
		before := a.X
		a.buttons(brawlInput{Attack: true}, now)
		a.buttons(brawlInput{}, now)
		d.buttons(brawlInput{Guard: true, Attack: true}, now) // K takes priority over a simultaneous J
		d.buttons(brawlInput{}, now)
		g.tick(now)
		if a.HP != 88 || d.HP != 96 || d.Stamina != 2 || d.GuardUntil > now || d.GuardHitUntil <= now || d.AttackUntil > now {
			t.Fatalf("counter should replace the punch with 12/4 damage once: attacker %+v defender %+v", a, d)
		}
		for i := int64(1); i <= 10; i++ {
			g.tick(now + 33*i)
		}
		if (a.X-before)*float64(facing) >= -70 || d.X != 480 || a.HP != 88 || d.HP != 96 {
			t.Fatal("attacker must travel away in either direction; defender holds position", a.X, d.X)
		}
	}
}

func TestBrawlGuardMissMultipleHitsAndKO(t *testing.T) {
	const now int64 = 10000
	g := testBrawlRoom(now)
	a, d := g.Players[0], g.Players[1]
	a.X, d.X = 440, 500
	d.buttons(brawlInput{Guard: true}, now)
	g.tick(now)
	a.buttons(brawlInput{Attack: true}, now+450)
	g.tick(now + 450)
	if a.HP != 100 || d.HP != 80 || d.Stamina != 2 {
		t.Fatal("late punch is an ordinary hit, not a refund or counter")
	}

	g = testBrawlRoom(now)
	a, d = g.Players[0], g.Players[1]
	closer := &brawlFighter{ID: 3, Slot: 2, Lives: 3, Connected: true}
	closer.spawn(now - 2000)
	g.Players = append(g.Players, closer)
	a.X, d.X, closer.X, closer.Facing = 440, 500, 540, -1
	a.buttons(brawlInput{Attack: true}, now)
	closer.buttons(brawlInput{Attack: true}, now)
	d.buttons(brawlInput{Guard: true}, now)
	g.tick(now)
	if closer.HP != 88 || a.HP != 100 || d.HP != 76 || d.Stamina != 2 {
		t.Fatal("one activation catches exactly one simultaneous strike, choosing the nearest")
	}

	g = testBrawlRoom(now)
	a, d = g.Players[0], g.Players[1]
	a.X, d.X, a.Lives, d.Lives, a.HP, d.HP = 450, 500, 1, 1, 12, 4
	a.buttons(brawlInput{Attack: true}, now)
	d.buttons(brawlInput{Guard: true}, now)
	g.tick(now)
	if g.Phase != "finished" || len(g.Winners) != 0 || a.Lives != 0 || d.Lives != 0 || a.KOs != 1 || d.KOs != 1 {
		t.Fatal("lethal counter and chip must both settle before deciding the winner")
	}
}

func TestBrawlDownPressOnlyDropsOneSurface(t *testing.T) {
	const now int64 = 10000
	g := testBrawlRoom(now)
	p := g.Players[0]
	// Start at the tip of the upper ledge and travel diagonally onto the lower
	// right ledge. Holding down may not pass that second ledge without a new tap.
	p.X, p.Y = 549, 165
	for i := int64(0); i < 16; i++ {
		p.buttons(brawlInput{Crouch: true, Right: true}, now+33*i)
		g.tick(now + 33*i)
	}
	if !p.Grounded || p.Y != 235 {
		t.Fatalf("holding down should land on the next ledge, got x=%.1f y=%.1f", p.X, p.Y)
	}
	p.buttons(brawlInput{}, now+600)
	p.buttons(brawlInput{Crouch: true}, now+600)
	g.tick(now + 600)
	if p.Grounded || p.Y <= 235 {
		t.Fatal("a second press can drop from the next ledge")
	}
}
