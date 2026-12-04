import {beforeEach,describe,it,expect,vi} from "vitest";
const m=vi.hoisted(()=>({session:vi.fn(),rpc:vi.fn(),read:vi.fn()}));
vi.mock("@/lib/supabase/auth",()=>({getSession:m.session}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({rpc:m.rpc})}));
vi.mock("@/lib/db/goals",()=>({goalsWorkspace:m.read}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
import {POST} from "./route";
const id="8f2d59dd-aedf-45ff-a8ef-04809208f1a0";
const req=(data:unknown)=>new Request("https://housepro.pt/api/goals",{method:"POST",body:JSON.stringify(data)});
beforeEach(()=>{vi.clearAllMocks();m.session.mockResolvedValue({agent:{id}});m.rpc.mockResolvedValue({error:null});});
describe("goal write authorization",()=>{
 it("binds personal targets to the authenticated agent, ignoring supplied owner",async()=>{expect((await POST(req({action:"personal",agentId:"other",revenue:75000,listings:15,version:0,p_actor:"other"}))).status).toBe(200);expect(m.rpc).toHaveBeenCalledWith("save_consultant_goal",expect.objectContaining({p_actor:id,p_agent:id,p_broker:false}));});
 it("blocks demo, signed-out and view-as writes before reaching the database",async()=>{for(const session of [null,{demo:true},{viewingAs:true}]){m.session.mockResolvedValue(session);expect((await POST(req({action:"personal"}))).status).toBe(401);}expect(m.rpc).not.toHaveBeenCalled();});
 it("returns a conflict on stale versions and refuses decreases",async()=>{m.rpc.mockResolvedValueOnce({error:{code:"40001",message:"stale_version"}});expect((await POST(req({action:"personal",revenue:75000,listings:15,version:0}))).status).toBe(409);m.rpc.mockResolvedValueOnce({error:{message:"goals_may_only_increase"}});expect((await POST(req({action:"personal",revenue:60000,listings:12,version:1}))).status).toBe(403);});
 it("validates collective rewards and broker actions before calling privileged RPCs",async()=>{expect((await POST(req({action:"create",agencyId:id,title:"Bad"}))).status).toBe(422);expect((await POST(req({action:"broker",agentId:"bad",revenue:70000,listings:5,version:0}))).status).toBe(422);expect(m.rpc).not.toHaveBeenCalled();});
});
