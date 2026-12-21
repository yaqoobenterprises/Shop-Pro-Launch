# Task 17: sale and purchase returns

Two new entry kinds, `sale_return` and `purchase_return`, with the same inputs as `sale` and `purchase`.

| Kind | Lines (exact paisa) |
| --- | --- |
| Sale return, by item | Dr the item's income account at the price; Dr Inventory at average cost (last cost when none on hand); Cr COGS the same cost |
| Sale return, by amount | Dr the chosen income account |
| Sale return, settlement | Cash/bank: Cr money. On their account: Cr Receivable up to what they owe, the rest Cr Customer advance |
| Purchase return | Cr Inventory at average issue cost; the refund minus that cost to COGS (Cr if above, Dr if below), so stock value is never distorted |
| Purchase return, settlement | Cash/bank: Dr money. On their account: Dr Payable up to what we owe, the rest Dr Supplier advance |

Stock may go below zero exactly as for sales (existing policy). Profit falls by the returned sale's margin; a purchase return at cost leaves profit unchanged.

Database: migration `20261221090000_returns.sql` adds the two enum values and replaces `private.derive` with the same body plus these branches. Parity: both kinds are in the randomised SQL/engine replay.
