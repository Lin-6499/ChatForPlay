package main

type estateLoan struct {
	Principal int    `json:"principal"`
	Interest  int    `json:"interest"`
	Repaid    int    `json:"repaid"`
	DueTurn   int    `json:"due_turn"`
	Status    string `json:"status"`
}
type estateBankEntry struct {
	Seq       int    `json:"seq"`
	At        int64  `json:"at"`
	UserID    int64  `json:"user_id"`
	Kind      string `json:"kind"`
	Amount    int    `json:"amount"` // positive: bank pays player; negative: player pays bank
	LoanDelta int    `json:"loan_delta"`
}

func (p *estatePlayer) loanBalance() int {
	if p.Loan == nil || p.Loan.Status != "active" {
		return 0
	}
	return max(0, p.Loan.Principal+p.Loan.Interest-p.Loan.Repaid)
}
func (g *estateGame) bankEntry(uid int64, kind string, amount, loanDelta int, now int64) {
	g.BankLedger = append(g.BankLedger, estateBankEntry{Seq: len(g.BankLedger) + 1, At: now, UserID: uid, Kind: kind, Amount: amount, LoanDelta: loanDelta})
}
func (g *estateGame) bankAction(uid int64, in estateRequest, now int64) error {
	p := g.player(uid)
	if p == nil || p.Bankrupt || g.Players[g.Current].ID != uid {
		return gameFail(403, "只有当前未破产玩家能操作银行")
	}
	if g.Ruleset != "estate-v3" {
		return gameFail(409, "此局未启用贷款规则；可继续使用地产抵押")
	}
	switch in.Action {
	case "borrow":
		if g.Phase != "management" || p.Loan != nil {
			return gameFail(409, "仅掷骰前可以借款，每人每局限一次")
		}
		if in.Amount < 100 || in.Amount > 500 || in.Amount%100 != 0 {
			return gameFail(400, "借款需为100–500之间的100倍数")
		}
		interest := in.Amount / 10
		p.Loan = &estateLoan{Principal: in.Amount, Interest: interest, DueTurn: p.Turns + 3, Status: "active"}
		p.Cash += in.Amount
		g.bankEntry(uid, "贷款发放", in.Amount, in.Amount+interest, now)
		g.log(now, "%s借款%d，固定利息%d，合计应还%d；第%d个个人回合开始时到期。", p.Name, in.Amount, interest, in.Amount+interest, p.Loan.DueTurn)
	case "repay":
		if g.Phase != "management" {
			return gameFail(409, "仅掷骰前可主动还款；到期债务需按偿债流程处理")
		}
		balance := p.loanBalance()
		if balance == 0 || in.Amount < 1 || in.Amount > balance || in.Amount > p.Cash {
			return gameFail(409, "还款需为正整数，且不超过欠款及现有现金")
		}
		p.spend(in.Amount)
		g.repayLoan(p, in.Amount, now)
		g.log(now, "%s偿还贷款%d，剩余应还%d。", p.Name, in.Amount, p.loanBalance())
	default:
		return gameFail(400, "未知银行操作")
	}
	return nil
}
func (g *estateGame) repayLoan(p *estatePlayer, amount int, now int64) {
	p.Loan.Repaid += amount
	if p.Loan.Repaid >= p.Loan.Principal+p.Loan.Interest {
		p.Loan.Status = "repaid"
	}
	g.bankEntry(p.ID, "贷款还款", -amount, -amount, now)
}
func (g *estateGame) writeOffLoan(p *estatePlayer, now int64) {
	balance := p.loanBalance()
	if balance > 0 {
		p.Loan.Status = "written_off"
		g.bankEntry(p.ID, "破产贷款核销", 0, -balance, now)
		g.log(now, "%s未还贷款%d因破产核销，不转移给其他玩家。", p.Name, balance)
	}
}
func (g *estateGame) resumeTurnStart(now int64) {
	g.DebtKind = ""
	if g.Players[g.Current].Checked {
		g.phase("check_decision", now, 45)
	} else {
		g.phase("management", now, 45)
	}
}
func (g *estateGame) socialRules() bool { return g.Ruleset == "estate-v2" || g.Ruleset == "estate-v3" }
