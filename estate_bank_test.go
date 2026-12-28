package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func bankGame() estateGame {
	g := socialGame()
	g.Ruleset = "estate-v3"
	g.Players[0].Turns = 1
	return g
}
func TestEstateLoanTermsAndNetWorth(t *testing.T) {
	g := bankGame()
	before := g.scores()
	var prior int
	for _, s := range before {
		if s.ID == 1 {
			prior = s.Total
		}
	}
	if err := g.bankAction(1, estateRequest{Action: "borrow", Amount: 500}, 1000); err != nil {
		t.Fatal(err)
	}
	p := &g.Players[0]
	if p.Cash != 2500 || p.loanBalance() != 550 || p.Loan.DueTurn != 4 || p.Loan.Interest != 50 {
		t.Fatalf("terms %+v", p)
	}
	for _, s := range g.scores() {
		if s.ID == 1 && (s.Total != prior-50 || s.LoanDebt != 550) {
			t.Fatal("loan inflates score")
		}
	}
	if err := g.bankAction(1, estateRequest{Action: "borrow", Amount: 100}, 1001); err == nil {
		t.Fatal("second loan")
	}
	if err := g.bankAction(1, estateRequest{Action: "repay", Amount: 50}, 1002); err != nil {
		t.Fatal(err)
	}
	if p.Cash != 2450 || p.loanBalance() != 500 {
		t.Fatal("partial payment")
	}
	if err := g.bankAction(1, estateRequest{Action: "repay", Amount: 500}, 1003); err != nil {
		t.Fatal(err)
	}
	if p.loanBalance() != 0 || p.Loan.Status != "repaid" || p.Cash != 1950 {
		t.Fatal("full payment")
	}
	if err := g.bankAction(1, estateRequest{Action: "borrow", Amount: 100}, 1004); err == nil {
		t.Fatal("repaid loan recycled")
	}
	if len(g.BankLedger) != 3 || g.BankLedger[0].LoanDelta != 550 || g.BankLedger[2].LoanDelta != -500 {
		t.Fatal("loan ledger")
	}
}
func TestEstateLoanPermissions(t *testing.T) {
	for _, n := range []int{-100, 0, 99, 101, 600} {
		g := bankGame()
		if g.bankAction(1, estateRequest{Action: "borrow", Amount: n}, 1000) == nil {
			t.Fatalf("accepted %d", n)
		}
	}
	g := bankGame()
	if g.bankAction(2, estateRequest{Action: "borrow", Amount: 100}, 1000) == nil {
		t.Fatal("off-turn loan")
	}
	g.Phase = "debt"
	if g.bankAction(1, estateRequest{Action: "borrow", Amount: 100}, 1000) == nil {
		t.Fatal("rescue borrowing")
	}
	for _, rules := range []string{"estate-v1", "estate-v2"} {
		g := bankGame()
		g.Ruleset = rules
		if g.bankAction(1, estateRequest{Action: "borrow", Amount: 100}, 1000) == nil {
			t.Fatal("legacy loan enabled")
		}
	}
}
func TestEstateLoanMaturityContinuesTurn(t *testing.T) {
	g := bankGame()
	g.bankAction(1, estateRequest{Action: "borrow", Amount: 100}, 1000)
	g.Players[0].Turns = 2
	g.begin(2000)
	if g.Players[0].loanBalance() != 110 {
		t.Fatal("charged early")
	}
	g.Players[0].Checked = true
	g.begin(3000)
	if g.Players[0].loanBalance() != 0 || g.Players[0].Cash != 1990 || g.Phase != "check_decision" || g.Players[0].Turns != 4 {
		t.Fatal("mature loan consumed turn or skipped check")
	}
	g.begin(4000)
	if g.Players[0].Cash != 1990 {
		t.Fatal("mature loan charged again")
	}
	g = bankGame()
	g.bankAction(1, estateRequest{Action: "borrow", Amount: 500}, 1000)
	g.bankAction(1, estateRequest{Action: "repay", Amount: 100}, 1001)
	g.Players[0].Cash = 450
	g.Players[0].Turns = 3
	g.begin(2000)
	if g.Phase != "management" || g.Players[0].Cash != 0 || g.Players[0].loanBalance() != 0 {
		t.Fatal("maturity did not respect partial payment")
	}
}
func TestEstateLoanDebtAndDefault(t *testing.T) {
	g := bankGame()
	g.bankAction(1, estateRequest{Action: "borrow", Amount: 500}, 1000)
	g.Players[0].Turns = 3
	g.Players[0].Cash = 500
	g.begin(2000)
	if g.Phase != "debt" || g.DebtKind != "loan" || g.Debt != 550 {
		t.Fatal("loan not due")
	}
	if err := g.action(1, "mortgage", 1, 3000); err != nil {
		t.Fatal(err)
	}
	if g.Phase != "management" || g.Players[0].Cash != 50 || g.Players[0].loanBalance() != 0 || g.Debt != 0 || g.Players[0].Turns != 4 {
		t.Fatal("loan liquidation did not continue turn")
	}
	g = bankGame()
	g.bankAction(1, estateRequest{Action: "borrow", Amount: 500}, 1000)
	g.Players[0].Cash = 0
	g.Players[0].Turns = 3
	g.begin(2000)
	g.liquidate(62000)
	if !g.Players[0].Bankrupt || g.Players[0].Loan.Status != "written_off" || g.Players[0].loanBalance() != 0 {
		t.Fatal("default not cleared")
	}
	last := g.BankLedger[len(g.BankLedger)-1]
	if last.Kind != "破产贷款核销" || last.LoanDelta != -450 {
		t.Fatalf("bad default ledger %+v", last)
	}
}
func TestEstateBankLedgerAndNonbankRent(t *testing.T) {
	g := bankGame()
	g.manage("mortgage", 1, 1000)
	g.manage("redeem", 1, 1001)
	if len(g.BankLedger) != 2 || g.BankLedger[0].Amount != 100 || g.BankLedger[1].Amount != -110 {
		t.Fatal("mortgage ledger")
	}
	g.Current = 1
	g.Players[1].Position = 1
	g.land(1002)
	if len(g.BankLedger) != 2 {
		t.Fatal("rent incorrectly counted as bank income")
	}
}
func TestEstateOrdinaryBankruptcyWithLoan(t *testing.T) {
	g := bankGame()
	g.Properties = make([]estateProperty, 24)
	g.bankAction(1, estateRequest{Action: "borrow", Amount: 500}, 1000)
	g.Players[0].Cash = 40
	g.pay(100, 2, 2000)
	g.liquidate(62000)
	if g.Players[1].Cash != 2040 || !g.Players[0].Bankrupt || g.Players[0].loanBalance() != 0 {
		t.Fatal("ordinary creditor priority changed")
	}
	if g.BankLedger[len(g.BankLedger)-1].LoanDelta != -550 {
		t.Fatal("unpaid loan not written off")
	}
}
func TestEstateLoanHTTPRetryAndReplay(t *testing.T) {
	f := testApp(t)
	v := createEstateTest(t, f)
	tx, _ := f.app.store.Begin()
	g, _ := loadEstate(tx, v.Game.ID)
	g.Phase = "management"
	g.Round = 1
	g.Players[0].Turns = 1
	g.Deadline = time.Now().Add(time.Minute).UnixMilli()
	g.Version++
	saveEstate(tx, &g)
	tx.Commit()
	route := fmt.Sprintf("/api/v1/estate/matches/%d", g.ID)
	op := map[string]any{"client_id": randomToken(18), "version": g.Version, "action": "borrow", "amount": 300}
	f.request(t, f.admin, "POST", route+"/actions", op, 200, &v)
	version := v.Game.Version
	f.request(t, f.admin, "POST", route+"/actions", op, 200, &v)
	if v.Game.Version != version || v.Game.Players[0].Cash != 2300 || len(v.Game.BankLedger) != 1 {
		t.Fatal("duplicate borrowing")
	}
	f.request(t, f.admin, "GET", fmt.Sprintf("%s/replay?version=%d", route, version), nil, 200, &v)
	if v.Game.Players[0].loanBalance() != 330 {
		t.Fatal("loan missing from historical snapshot")
	}
}

func TestEstateBankUIFixture(t *testing.T) {
	dir := os.Getenv("LINCHAT_ESTATE_BANK_DATA")
	if dir == "" {
		t.Skip("isolated browser fixture only")
	}
	dir, _ = filepath.Abs(dir)
	root, _ := filepath.Abs(filepath.Join("dist", "verification"))
	if filepath.Dir(dir) != root || !strings.HasPrefix(filepath.Base(dir), "campaign-demo-") {
		t.Fatal("not isolated")
	}
	db, err := openStore(filepath.Join(dir, "linchat.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var name string
	db.QueryRow("SELECT username FROM users WHERE id=1").Scan(&name)
	if name != "demo_owner" {
		t.Fatal("not fixture")
	}
	tx, _ := db.Begin()
	defer tx.Rollback()
	var id int64
	tx.QueryRow("SELECT MAX(id) FROM estate_games").Scan(&id)
	g, err := loadEstate(tx, id)
	if err != nil {
		t.Fatal(err)
	}
	g.Phase = "management"
	g.Current = 0
	g.Round = 1
	g.Deadline = time.Now().Add(45 * time.Second).UnixMilli()
	for i := range g.Players {
		g.Players[i].Turns = 1
	}
	g.Properties[1] = estateProperty{Owner: g.Players[0].ID, Level: 1}
	if os.Getenv("LINCHAT_ESTATE_BANK_STAGE") == "due" {
		p := &g.Players[0]
		p.Loan = &estateLoan{Principal: 100, Interest: 10, DueTurn: 4, Status: "active"}
		p.Turns = 3
		p.Cash = 60
		g.begin(time.Now().UnixMilli())
	}
	g.Version++
	if err = saveEstate(tx, &g); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
}
