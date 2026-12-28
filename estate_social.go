package main

import "fmt"

type estateTrade struct {
	From           int64 `json:"from"`
	To             int64 `json:"to"`
	GiveTiles      []int `json:"give_tiles"`
	TakeTiles      []int `json:"take_tiles"`
	GiveCash       int   `json:"give_cash"`
	TakeCash       int   `json:"take_cash"`
	ReturnDeadline int64 `json:"return_deadline"`
}
type estateAuction struct {
	Tile   int   `json:"tile"`
	Bid    int   `json:"bid"`
	Bidder int64 `json:"bidder"`
}

func (g *estateGame) watching(uid int64) bool {
	for _, id := range g.Spectators {
		if id == uid {
			return true
		}
	}
	return false
}
func (g *estateGame) canRead(uid int64) bool {
	return g.player(uid) != nil || (g.AllowSpectators && g.watching(uid))
}

func (g *estateGame) checkTrade(t *estateTrade) error {
	from, to := g.player(t.From), g.player(t.To)
	if from == nil || to == nil || from == to || from.Bankrupt || to.Bankrupt {
		return gameFail(400, "请选择未破产的另一名玩家")
	}
	if t.GiveCash < 0 || t.TakeCash < 0 || t.GiveCash > 1000000 || t.TakeCash > 1000000 {
		return gameFail(400, "交易现金范围为0–1000000")
	}
	if from.Cash < t.GiveCash || to.Cash < t.TakeCash {
		return gameFail(409, "交易一方现金不足")
	}
	if len(t.GiveTiles)+len(t.TakeTiles) == 0 && t.GiveCash == 0 && t.TakeCash == 0 {
		return gameFail(400, "交易内容不能为空")
	}
	seen := map[int]bool{}
	for _, side := range []struct {
		tiles []int
		owner int64
	}{{t.GiveTiles, t.From}, {t.TakeTiles, t.To}} {
		for _, id := range side.tiles {
			if id < 0 || id >= 24 || seen[id] {
				return gameFail(400, "地产编号重复或无效")
			}
			seen[id] = true
			pr := g.Properties[id]
			if pr.Owner != side.owner || pr.Level != 1 || pr.Mortgaged {
				return gameFail(409, "只能交易各自拥有、未升级且未抵押的地产")
			}
		}
	}
	return nil
}
func (g *estateGame) offerTrade(uid int64, in estateRequest, now int64) error {
	if !g.socialRules() || g.Phase != "management" || g.Players[g.Current].ID != uid || g.TradeUsed {
		return gameFail(409, "仅当前玩家可在掷骰前发起交易，每回合限一次")
	}
	t := &estateTrade{From: uid, To: in.To, GiveTiles: in.GiveTiles, TakeTiles: in.TakeTiles, GiveCash: in.GiveCash, TakeCash: in.TakeCash, ReturnDeadline: g.Deadline}
	if len(t.GiveTiles) > 14 || len(t.TakeTiles) > 14 {
		return gameFail(400, "交易地产过多")
	}
	if err := g.checkTrade(t); err != nil {
		return err
	}
	g.Trade = t
	g.TradeUsed = true
	g.phase("trade_decision", now, 20)
	g.Deadline = min(g.Deadline, t.ReturnDeadline)
	g.log(now, "%s向%s提出交易：付%d、收%d；等待对方确认。", g.player(uid).Name, g.player(t.To).Name, t.GiveCash, t.TakeCash)
	return nil
}
func (g *estateGame) closeTrade(now int64, reason string) {
	if g.Trade == nil {
		return
	}
	g.Phase = "management"
	g.Deadline = g.Trade.ReturnDeadline
	g.Trade = nil
	g.log(now, "交易%s，继续原回合（不延长掷骰期限）。", reason)
}
func (g *estateGame) respondTrade(uid int64, action string, now int64) error {
	t := g.Trade
	if g.Phase != "trade_decision" || t == nil {
		return gameFail(409, "交易已失效")
	}
	if action == "trade_cancel" {
		if uid != t.From {
			return gameFail(403, "只有发起方能撤回")
		}
		g.closeTrade(now, "已撤回")
		return nil
	}
	if uid != t.To {
		return gameFail(403, "只有接收方能确认或拒绝")
	}
	if action == "trade_decline" {
		g.closeTrade(now, "已拒绝")
		return nil
	}
	if err := g.checkTrade(t); err != nil {
		return err
	}
	from, to := g.player(t.From), g.player(t.To)
	from.spend(t.GiveCash)
	to.spend(t.TakeCash)
	from.Cash += t.TakeCash
	to.Cash += t.GiveCash
	for _, tile := range t.GiveTiles {
		g.Properties[tile].Owner = t.To
	}
	for _, tile := range t.TakeTiles {
		g.Properties[tile].Owner = t.From
	}
	names := func(ids []int) string {
		s := ""
		for i, id := range ids {
			if i > 0 {
				s += "、"
			}
			s += estateMap()[id].Name
		}
		if s == "" {
			return "无地产"
		}
		return s
	}
	g.log(now, "交易成交：%s给出%s和%d现金；%s给出%s和%d现金。", from.Name, names(t.GiveTiles), t.GiveCash, to.Name, names(t.TakeTiles), t.TakeCash)
	g.closeTrade(now, "已成交")
	return nil
}
func (g *estateGame) startAuction(now int64) {
	g.Auction = &estateAuction{Tile: g.Players[g.Current].Position}
	g.phase("auction", now, 20)
	g.log(now, "%s进入20秒公开拍卖，起价10，每次至少加价10；所有未破产玩家可参与。", estateMap()[g.Auction.Tile].Name)
}
func (g *estateGame) bid(uid int64, amount int, now int64) error {
	p := g.player(uid)
	a := g.Auction
	if g.Phase != "auction" || a == nil || !g.socialRules() {
		return gameFail(409, "当前没有拍卖")
	}
	if p == nil || p.Bankrupt {
		return gameFail(403, "只有未破产玩家能竞价")
	}
	if amount < a.Bid+10 || amount > p.Cash {
		return gameFail(409, "出价至少高10，且不能超过现有现金")
	}
	a.Bid = amount
	a.Bidder = uid
	g.log(now, "%s出价%d竞拍%s。", p.Name, amount, estateMap()[a.Tile].Name)
	return nil
}
func (g *estateGame) finishAuction(now int64) {
	a := g.Auction
	if a == nil {
		g.end(now)
		return
	}
	if a.Bidder != 0 {
		p := g.player(a.Bidder)
		if p == nil || p.Bankrupt || p.Cash < a.Bid || g.Properties[a.Tile].Owner != 0 {
			g.log(now, "拍卖校验失败，地产仍由银行持有。")
		} else {
			p.spend(a.Bid)
			g.bankEntry(p.ID, "拍卖购地", -a.Bid, 0, now)
			g.Properties[a.Tile] = estateProperty{Owner: p.ID, Level: 1}
			g.log(now, "%s以%d拍得%s。", p.Name, a.Bid, estateMap()[a.Tile].Name)
		}
	} else {
		g.log(now, "无人竞价，%s流拍。", estateMap()[a.Tile].Name)
	}
	g.Auction = nil
	g.end(now)
}
func (g *estateGame) socialAction(uid int64, in estateRequest, now int64) error {
	switch in.Action {
	case "trade_offer":
		return g.offerTrade(uid, in, now)
	case "trade_accept", "trade_decline", "trade_cancel":
		return g.respondTrade(uid, in.Action, now)
	case "bid":
		return g.bid(uid, in.Amount, now)
	default:
		return fmt.Errorf("unhandled social action")
	}
}
