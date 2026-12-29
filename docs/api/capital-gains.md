# Capital gains tax estimate (overseas stocks)

## `GET /balance/capital-gains?year`

JWT. `CapitalGainsService` (`balance/restapi/capital-gains.*`), pure functions in `balance/capital-gains.ts`. An estimate of the tax to file for one year, not a tax return.

- `year` (2000–2100) optional, default this year (Asia/Seoul).
- Only `NORMAL` accounts and `USD` securities. Only `TRADE` rows; transfers out use up lots but make no gain.
- Response: `items[]` per security sold that year (ISIN order) and `total`, all KRW strings. `total` also has `deduction`, `taxBase` and `estimatedTax`. A loss gives 0 for those three.
- `saleCount` counts sold rows (one broker order can be several rows), `estimatedSaleCount` those valued at the sale date's close (see `purchases.md`), `missingSaleCount` those left out of the amounts because no price or rate is known.
- No online refresh and no 404 for missing prices or rates.

## Calculation

| Step | Rule | Basis |
|---|---|---|
| Acquisition cost | First in, first out per account and security (`matchFifo`), ignoring how the app paired the sale (picked row or LIFO) | Income Tax Act Enforcement Decree art. 162(5) as quoted in 국세청 국제세원-229 (2010-05-10) |
| Year | The year of the settlement date in Korea | 국세청 position reported by 서울신문 (2026-05-25) |
| Settlement date | Trade date + 1 US trading day (+ 2 for trades before 2024-05-28), then the next Korean business day (`usdSettlementDate`) | US T+1 since 2024-05-28 (비즈워치 2024-05-23); domestic settlement is one day later. The + 2 is the earlier US T+2 |
| Year-end closing | The last weekday of December counts as a Korean business day although the KRX is closed | Banks are open (KIS `bzdy_yn` = Y on 2026-12-31). Brokers' notices for 2025: last trade 12-29 (Mon), settled 12-31 (Wed) |
| KRW conversion | USD rate on or before the settlement date of the sale and of each purchase; without one, the rate stored on the row | 국제세원-229: rate on the day the money enters or leaves the account |
| Deduction | 2,500,000 KRW per year, once on the total | Income Tax Act art. 103 |
| Rate | 22 % = 20 % + local income tax 2 % | 국세청 press release (nttSn=1350890) |

Splits: quantities are put on one common date before matching, and the cost of a lot does not change (`stock-splits.md`).

Sources (checked 2026-12-28; the text of the decree itself could not be loaded from law.go.kr, so it is cited through the ruling):

- 국제세원-229: https://casenote.kr/국세청/국제세원-229-2f375e
- 서면-2022-국제세원-0764 (moving average allowed when the broker applies it consistently): https://www.taxcanvas.kr/core/case/200000000000010948
- 세무사신문 (FIFO/moving average, 기준환율, deduction, rate): https://webzine.kacta.or.kr/news/articleView.html?idxno=22952
- 서울신문 (settlement date decides the year): https://www.seoul.co.kr/news/newsView.php?id=20260525500093
- Last trade date for 2025, checked 2026-12-29: https://www.myasset.com/myasset/customer/notice/CU_0201000_P2.cmd?SEQ=202512101329000000000004&gubun=norNotice (유안타증권)
- 소득세법 제103조: https://casenote.kr/법령/소득세법/제103조
- 국세청 press release (rates): https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?nttSn=1350890

## Limits

- Commissions and other fees are not stored, so they are not deducted; the real tax is a little lower.
- A broker may use the moving average instead of FIFO. Sources disagree on whether several accounts are matched together or per account; this uses per account, as brokers' statements do.
- The rate is the stored daily close, not the official 매매기준율.
- Trading days come from stored prices for past dates and stored holidays for coming ones (see Trading days in `securities.md`). No source gives past holidays, so for trades older than the stored prices (US: 2 years at most) only weekends are skipped, and a day whose prices were never collected looks like a holiday. The broker's or KSD's delays are not known either; check trades of the last days of December with the broker.
- Gains and losses of taxable domestic stocks, which share the same deduction, are not included. The 10 % rate for small companies is not applied.
- Shares received by transfer have the import-day close as their cost (see `broker-import.md`), not the original one.
