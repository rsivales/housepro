import {describe,it,expect} from "vitest";
import {effectiveTargets,validateTargets,validTeamGoal,type TargetRow} from "./model";
import type {CommissionCycle} from "@/lib/data/commission-cycle";
const cycle={annualRevenueGoal:60000,annualListingsGoal:12} as CommissionCycle;
const row={broker_revenue:75000,broker_listings:15,personal_revenue:90000,personal_listings:20,version:3} as TargetRow;
describe("consultant goal floors",()=>{
 it("takes the highest approved, broker and personal targets",()=>expect(effectiveTargets(cycle,row)).toEqual({baseRevenue:75000,baseListings:15,revenue:90000,listings:20,version:3}));
 it("cannot lower approved targets even if an old record has smaller values",()=>expect(effectiveTargets(cycle,{...row,broker_revenue:1000,personal_revenue:1000,broker_listings:0,personal_listings:0})).toMatchObject({revenue:60000,listings:12}));
 it("uses the base when the new annual cycle has no personal record",()=>expect(effectiveTargets(cycle)).toMatchObject({revenue:60000,listings:12,version:0}));
 it("rejects invalid numbers and fractional listing counts",()=>{expect(validateTargets({revenue:60000,listings:12,version:0})).toBe(true);expect(validateTargets({revenue:NaN,listings:12,version:0})).toBe(false);expect(validateTargets({revenue:60000,listings:1.5,version:0})).toBe(false);});
});
describe("team reward validation",()=>{
 const goal={title:"Conquistas",reward:"Jantar para toda a equipa",metric:"deals",target:10,startsOn:"2026-12-01",endsOn:"2026-12-31"};
 it("requires a measurable goal, period and reward",()=>{expect(validTeamGoal(goal)).toBe(true);for(const data of [{...goal,reward:""},{...goal,endsOn:"2026-11-30"},{...goal,startsOn:"2026-02-31"},{...goal,target:1.5},{...goal,metric:"unknown"}])expect(validTeamGoal(data)).toBe(false);});
});
