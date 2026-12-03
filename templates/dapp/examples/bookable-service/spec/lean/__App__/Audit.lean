import __App__.Dispute

/-! Axiom audit for the worked dispute model.

`voteOnce` is the obligation named by `spec/flows/core.yaml`; the other two theorems are
printed so a reviewer can inspect the model's claims. This is a shallow model, not a
Rholang refinement. -/

#print axioms __App__.voteOnce
#print axioms __App__.providerExcluded
#print axioms __App__.settleConserves
