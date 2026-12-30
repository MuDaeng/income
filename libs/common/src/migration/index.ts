import type { MigrationInterface } from 'typeorm';
import { Baseline1798383121848 } from './1798383121848-baseline.js';
import { AddStockSplit1798385186542 } from './1798385186542-add-stock-split.js';
import { AddSalePrice1798386427396 } from './1798386427396-add-sale-price.js';
import { AddDividendSpecial1798387430773 } from './1798387430773-add-dividend-special.js';
import { AddDividendGoal1798387430774 } from './1798387430774-add-dividend-goal.js';
import { AddOtherFinancialIncome1798388631625 } from './1798388631625-add-other-financial-income.js';
import { AddNotification1798389725300 } from './1798389725300-add-notification.js';
import { AddMarketHoliday1798551395820 } from './1798551395820-add-market-holiday.js';
import { AddHighDividendCompany1798552287780 } from './1798552287780-add-high-dividend-company.js';
import { AddHealthInsuranceType1798552690283 } from './1798552690283-add-health-insurance-type.js';
import { AddPaidNextMonth1798556045010 } from './1798556045010-add-paid-next-month.js';
import { DividendSameDayKey1798590056154 } from './1798590056154-dividend-same-day-key.js';
import { RestoreOldUsPrices1798592400000 } from './1798592400000-restore-old-us-prices.js';

/** 실행 순서대로 적은 migration 목록. 번들로 배포하므로 파일 glob 대신 클래스를 직접 넣는다 */
export const MIGRATIONS: (new () => MigrationInterface)[] = [
  Baseline1798383121848,
  AddStockSplit1798385186542,
  AddSalePrice1798386427396,
  AddDividendSpecial1798387430773,
  AddDividendGoal1798387430774,
  AddOtherFinancialIncome1798388631625,
  AddNotification1798389725300,
  AddMarketHoliday1798551395820,
  AddHighDividendCompany1798552287780,
  AddHealthInsuranceType1798552690283,
  AddPaidNextMonth1798556045010,
  DividendSameDayKey1798590056154,
  RestoreOldUsPrices1798592400000,
];
