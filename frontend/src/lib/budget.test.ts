import { describe, expect, it } from 'vitest';
import type { BudgetPolicyCurve } from '../api/types';
import { bestIndex, chooseIndexOneSE, deltaVsResponse, indexForTarget, indexWithinBudget, normalCdf, profitSeries, type BudgetParams } from './budget';

// Fixture kiểm thử minh họa; P và phương sai giả định, không phải báo cáo nghiên cứu.
const grid = [0, 10, 20, 50, 100];
const zeros = [0, 0, 0, 0, 0];
const curve = (n: number[], i: number[], p: number[], extra: Partial<BudgetPolicyCurve> = {}): BudgetPolicyCurve => ({
  method: 'uplift', variant: 's_learner', n_offers: n, incremental: i, treated_purchases: p,
  var_incremental: [0, 100, 400, 900, 1600], var_treated_purchases: zeros, cov_incremental_purchases: zeros, var_offers: zeros, cov_incremental_offers: zeros, cov_purchases_offers: zeros, ...extra,
});
const N = [0, 4001, 8002, 20004, 40008];
const uplift = curve(N, [0, 445.53, 649.1, 908.11, 1328.98], [0, 2300, 4377, 11500, 25485],
  { d_var_incremental: [0, 50, 200, 500, 0], d_var_treated_purchases: zeros, d_cov: zeros, d_var_offers: zeros, d_cov_incremental_offers: zeros, d_cov_purchases_offers: zeros });
const response = curve(N, [0, 198.92, 249.64, 650.38, 1328.98], [0, 3780, 7434, 16000, 25485], { method: 'response', variant: null });
const random = curve(N, [0, 132.91, 265.81, 664.49, 1328.98], [0, 2549, 5097, 12743, 25485], { method: 'random', variant: null });
const P: BudgetParams = { margin: 300_000, contactCost: 10_000, discount: 0, scale: 1 };

describe('lợi nhuận = m·I − c·N − d·P', () => {
  it('khớp tính tay tại K = 20% (Uplift 649,1 lượt; 8.002 suất)', () => {
    const s = profitSeries(uplift, grid, P);
    expect(s[2].profit).toBeCloseTo(649.1 * 300_000 - 8002 * 10_000, 3); // ≈ 114,71 triệu
    expect(profitSeries(response, grid, P)[2].profit).toBeCloseTo(249.64 * 300_000 - 8002 * 10_000, 3); // ≈ −5,1 triệu
    const withDiscount = profitSeries(uplift, grid, { ...P, discount: 10_000 })[2].profit;
    expect(withDiscount).toBeCloseTo(649.1 * 300_000 - 8002 * 10_000 - 4377 * 10_000, 3);
  });
  it('sai số chuẩn = m·sd(I) khi d = 0; nhân theo quy mô áp dụng', () => {
    expect(profitSeries(uplift, grid, P)[2].sd).toBeCloseTo(300_000 * 20, 6);
    const scaled = profitSeries(uplift, grid, { ...P, scale: 2 })[2];
    expect(scaled.profit).toBeCloseTo(2 * profitSeries(uplift, grid, P)[2].profit, 3);
    expect(scaled.sd).toBeCloseTo(2 * 300_000 * 20, 6);
  });
});

describe('trường hợp hiển nhiên', () => {
  it('chi phí = 0 → K tốt nhất trùng đỉnh lượt mua tăng thêm', () => {
    const s = profitSeries(uplift, grid, { ...P, contactCost: 0 });
    const maxI = uplift.incremental.indexOf(Math.max(...uplift.incremental));
    expect(bestIndex(s)).toBe(maxI);
  });
  it('chi phí rất cao → không tặng ai (K = 0)', () => {
    expect(bestIndex(profitSeries(uplift, grid, { ...P, contactCost: 1e9 }))).toBe(0);
  });
  it('Random: lợi nhuận tuyến tính theo số suất', () => {
    const s = profitSeries(random, grid, P);
    const per = s.slice(1).map((x) => x.profit / x.offers);
    per.forEach((v) => expect(v).toBeCloseTo(per[0], 0));
  });
  it('tặng 100%: mọi phương pháp cùng lợi nhuận khi không bị lọc điểm dương', () => {
    const at100 = [uplift, response, random].map((c) => profitSeries(c, grid, P)[4].profit);
    expect(at100[1]).toBeCloseTo(at100[0], 6);
    expect(at100[2]).toBeCloseTo(at100[0], 6);
  });
  it('với giả định ví dụ, Uplift lời nhất ở 20%, Response cùng mức thì lỗ', () => {
    expect(bestIndex(profitSeries(uplift, grid, P))).toBe(2);
    expect(profitSeries(response, grid, P)[2].profit).toBeLessThan(0);
  });
});

describe('câu hỏi phụ', () => {
  it('có sẵn ngân sách: chọn K lớn nhất không vượt số tiền', () => {
    const s = profitSeries(uplift, grid, P);
    expect(indexWithinBudget(s, P, 50_000_000)).toBe(1); // 4.001 suất × 10k = 40 triệu ≤ 50 triệu < 80 triệu
  });
  it('cần thêm khách mua: K nhỏ nhất đạt mục tiêu, -1 nếu không đạt', () => {
    const s = profitSeries(uplift, grid, P);
    expect(indexForTarget(s, 400)).toBe(1);
    expect(indexForTarget(s, 5000)).toBe(-1);
  });
  it('chênh lệch so với Response dùng phương sai ghép cặp', () => {
    const d = deltaVsResponse(uplift, response, grid, P, 2);
    expect(d.value).toBeCloseTo((649.1 - 249.64) * 300_000, 3);
    expect(d.sd).toBeCloseTo(300_000 * Math.sqrt(200), 6);
    expect(d.probPositive).toBeGreaterThan(0.99);
  });
  it('Φ chuẩn', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.959964)).toBeCloseTo(0.025, 3);
  });
});

describe('quy tắc một sai số chuẩn', () => {
  it('chọn mức nhỏ nhất có lợi nhuận ≥ (tốt nhất − 1 sai số)', () => {
    const s = [0, 10, 18, 20, 19].map((profit, i) => ({ pct: i * 10, offers: i, incremental: 0, purchases: 0, profit, sd: 3 }));
    expect(chooseIndexOneSE(s)).toBe(2); // tốt nhất 20 (i=3), ngưỡng 17 → i=2
  });
  it('mọi mức đều lỗ → không tặng', () => {
    const s = [0, -5, -2].map((profit, i) => ({ pct: i, offers: i, incremental: 0, purchases: 0, profit, sd: 1 }));
    expect(chooseIndexOneSE(s)).toBe(0);
  });
});


describe('regressions ngân sách', () => {
  const points = (profits: number[], sd: number[]) => profits.map((profit,i)=>({pct:i,offers:i,incremental:0,purchases:0,profit,sd:sd[i]}));
  it('one-SE chấp nhận K=0, không đề xuất lỗ',()=>expect(chooseIndexOneSE(points([0,-5,-2,2],[0,0,0,10]))).toBe(0));
  it('thiếu sai số chuẩn không đề xuất đỉnh dương',()=>expect(chooseIndexOneSE(points([0,2],[0,NaN]))).toBe(-1));
  it('giữ K nhỏ nhất khi số suất bão hòa',()=>{
    const s=points([0,2,2,2],[0,1,1,1]); s[2].offers=s[3].offers=1;
    expect(indexWithinBudget(s,{...P,contactCost:1},100)).toBe(1);
  });
  it('chênh lệch bằng 0 và SE bằng 0 không tạo NaN',()=>expect(deltaVsResponse(uplift,response,grid,P,0).probPositive).toBe(0.5));
  it('phương sai đủ I,N,P và các hiệp phương sai',()=>{
    const a=curve(N,zeros,zeros,{var_incremental:[0,4,4,4,4],var_treated_purchases:[0,9,9,9,9],cov_incremental_purchases:[0,6,6,6,6],var_offers:[0,1,1,1,1],cov_incremental_offers:[0,2,2,2,2],cov_purchases_offers:[0,3,3,3,3]});
    expect(profitSeries(a,grid,{margin:10,discount:3,contactCost:2,scale:1})[1].sd).toBeCloseTo(9,8);
  });
  it('báo cáo cũ không tạo CI giả với chi phí gửi dương',()=>expect(Number.isNaN(profitSeries({...uplift,var_offers:undefined},grid,P)[1].sd)).toBe(true));
});
