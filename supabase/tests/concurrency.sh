#!/usr/bin/env bash
# Races real parallel sessions against the locking in migration 21.
# Called by scripts/test-migrations.sh with PGHOST/PGPORT pointing at a disposable database.
set -euo pipefail
run() { psql -U postgres -v ON_ERROR_STOP=1 -qtA -c "set role service_role; $1"; }
fail() { echo "FAILED: $1"; exit 1; }
hex() { printf "%064x" $((900000 + $1)); }
STAGES="array['read_website']"
analysis() { run "select analysis_id from public.create_workspace_analysis('$1','https://$2','https://$2/','$2','$2','$2',600,$STAGES)"; }

# 1. Ten simultaneous new-domain creations by one Explorer: exactly one wins.
O=$(hex 1)
for i in $(seq 1 10); do (run "select analysis_id from public.create_workspace_analysis('$O','https://d$i.com','https://d$i.com/','d$i.com','d$i.com','d$i.com',600,$STAGES)" >/dev/null 2>&1 && echo ok || echo refused) & done > /tmp/ff_c1.$$ ; wait
[ "$(grep -c ok /tmp/ff_c1.$$)" = 1 ] || fail "parallel workspace creation: $(sort /tmp/ff_c1.$$ | uniq -c | xargs)"
echo "1 parallel workspace creation: 1 created, 9 refused"

# 2. Two accounts race to claim one anonymous owner (8 attempts): one claim, nothing doubled.
A=$(hex 2); U1=00000000-0000-4000-8000-00000000c001; U2=00000000-0000-4000-8000-00000000c002
run "select public.link_account('$U1','$(hex 3)'), public.link_account('$U2','$(hex 4)')" >/dev/null
AID=$(analysis "$A" anon-race.com)
run "insert into public.payment_checkouts values ('cks_race','dodo','test','$A','$AID','pdt_fp',now())" >/dev/null
run "select public.grant_founder_payment('pay_race','test','cks_race','$A','pdt_fp',1900,0,'USD')" >/dev/null
for i in 1 2 3 4; do run "select public.claim_anonymous_owner('$A','$(hex 3)','$U1')" & run "select public.claim_anonymous_owner('$A','$(hex 4)','$U2')" & done > /tmp/ff_c2.$$; wait
[ "$(grep -c claimed /tmp/ff_c2.$$)" = 1 ] || fail "claims: $(sort /tmp/ff_c2.$$ | uniq -c | xargs)"
TOTAL=$(run "select sum(refreshes_remaining)::text || '/' || count(*) filter (where founder_pass) from public.founder_entitlements where owner_hash in ('$A','$(hex 3)','$(hex 4)')")
[ "$TOTAL" = "10/1" ] || fail "entitlement duplicated: $TOTAL"
echo "2 claim race: $(sort /tmp/ff_c2.$$ | uniq -c | xargs); one pass and 10 refreshes in total"

# 3. Claim racing a late webhook, 15 rounds: every payment lands once, on the account.
for r in $(seq 1 15); do
  ANON=$(printf '%064x' $((1000 + r))); ACCT=$(printf '%064x' $((5000 + r))); U=$(printf '00000000-0000-4000-8000-%012d' $((7000 + r)))
  run "select public.link_account('$U','$ACCT')" >/dev/null
  AID=$(analysis "$ANON" "race$r.com")
  run "insert into public.payment_checkouts values ('cks_r$r','dodo','test','$ANON','$AID','pdt_fp',now())" >/dev/null
  run "select public.claim_anonymous_owner('$ANON','$ACCT','$U')" >/dev/null &
  run "select public.grant_founder_payment('pay_r$r','test','cks_r$r','$ANON','pdt_fp',1900,0,'USD')" > /tmp/ff_c3.$$ &
  wait
  grep -qx granted /tmp/ff_c3.$$ || fail "round $r grant: $(cat /tmp/ff_c3.$$)"
  STATE=$(run "select coalesce((select refreshes_remaining::text || founder_pass::text from public.founder_entitlements where owner_hash='$ACCT'),'none') || '|' || coalesce((select refreshes_remaining::text || founder_pass::text from public.founder_entitlements where owner_hash='$ANON'),'none')")
  # Claim first: the payment is routed to the account and the anonymous owner never gets a row.
  # Webhook first: the claim moves the pass and leaves the anonymous row empty. Either way, once.
  case "$STATE" in "10true|0false"|"10true|none") ;; *) fail "round $r state: $STATE" ;; esac
done
echo "3 claim vs webhook: 15/15 rounds granted exactly once to the claiming account, no deadlocks"

# 4. Eight simultaneous research starts on one analysis: one charge.
E=$(hex 5); U=00000000-0000-4000-8000-00000000e001
run "select public.link_account('$U','$E')" >/dev/null
AID=$(analysis "$E" research-race.com); run "update public.analyses set status='completed', completed_at=now() where id='$AID'" >/dev/null
for i in $(seq 1 8); do run "select public.claim_workspace_research('$AID','$E',false)" & done > /tmp/ff_c4.$$; wait
[ "$(grep -c included /tmp/ff_c4.$$)" = 1 ] && [ "$(grep -c existing /tmp/ff_c4.$$)" = 7 ] || fail "research race: $(sort /tmp/ff_c4.$$ | uniq -c | xargs)"
echo "4 research start race: 1 included, 7 existing"

# 5. Founder with 2 refreshes left refreshing 5 workspaces at once: exactly 2 succeed.
F=$(hex 6); U=00000000-0000-4000-8000-00000000f001
run "select public.link_account('$U','$F')" >/dev/null
run "update public.founder_entitlements set founder_pass = true, refreshes_remaining = 2 where owner_hash='$F'" >/dev/null
IDS=()
for i in 1 2 3 4 5; do ID=$(analysis "$F" "w$i.com"); IDS+=("$ID"); run "update public.analyses set status='completed', completed_at=now() where id='$ID'; select public.claim_workspace_research('$ID','$F',false)" >/dev/null; done
run "update public.workspaces set last_research_at = now() - interval '2 days' where owner_hash='$F'" >/dev/null
for ID in "${IDS[@]}"; do run "select public.claim_workspace_research('$ID','$F',true)" & done > /tmp/ff_c5.$$; wait
LEFT=$(run "select refreshes_remaining from public.founder_entitlements where owner_hash='$F'")
[ "$(grep -c refresh /tmp/ff_c5.$$)" = 2 ] && [ "$LEFT" = 0 ] || fail "refresh race: $(sort /tmp/ff_c5.$$ | uniq -c | xargs) left=$LEFT"
echo "5 refresh race: 2 refreshed, 3 exhausted, 0 left"
rm -f /tmp/ff_c*.$$
