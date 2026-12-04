import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({create:vi.fn(),email:vi.fn(),notify:vi.fn()}));
vi.mock("@/lib/db/repo",()=>({createLead:mocks.create,getAgentPublicById:vi.fn().mockResolvedValue(undefined)}));
vi.mock("@/lib/notify",()=>({notifyGeneric:mocks.email,notifyLead:mocks.notify}));
vi.mock("@/lib/supabase/env",()=>({isSupabaseConfigured:()=>false}));
import { POST } from "./route";
const submission={valorAquisicao:"180000",anoAquisicao:"2016",valorVenda:"320000",anoVenda:"2026",quota:"100",aquisicao:"compra",imt:"8000",residencia:"residente",name:"Maria",email:"maria@example.invalid",phone:"912345678",consent:true,ref:"8f2d59dd-aedf-45ff-a8ef-04809208f1a0"};
const request=(data:unknown,ip:string)=>new Request("https://housepro.pt/api/mais-valias",{method:"POST",headers:{"content-type":"application/json","x-real-ip":ip},body:JSON.stringify(data)});
beforeEach(()=>{vi.clearAllMocks();mocks.email.mockResolvedValue([]);mocks.notify.mockResolvedValue([]);mocks.create.mockImplementation(async input=>({...input,id:"saved-id",status:"novo",createdAt:new Date().toISOString()}));});
describe("capital gains intake recovery",()=>{
 it("returns 503 and does not email when persistence fails",async()=>{
  mocks.create.mockRejectedValueOnce(new Error("database unavailable"));
  const res=await POST(request(submission,"failure"));
  expect(res.status).toBe(503);expect(mocks.email).not.toHaveBeenCalled();expect(mocks.notify).not.toHaveBeenCalled();
 });
 it("keeps sensitive report details out of the lead and webhook",async()=>{
  const order:string[]=[];
  mocks.create.mockImplementationOnce(async input=>{order.push("save");return {...input,id:"saved-id",status:"novo",createdAt:new Date().toISOString()};});
  mocks.email.mockImplementationOnce(async()=>{order.push("email");return [];});
  const res=await POST(request({...submission,email:"saved@example.invalid"},"success"));
  expect(res.status).toBe(200);expect(await res.json()).toMatchObject({id:"saved-id",emailStatus:"pendente"});
  expect(order).toEqual(["save","email"]);
  const saved=mocks.create.mock.calls[0][0];
  expect(saved.ownerId).toBe(submission.ref);expect(saved.message).not.toContain("Base potencialmente sujeita a tributação");expect(saved.message).not.toContain("320000");
  expect(mocks.email.mock.calls[0][0]).toMatchObject({privateReport:true});
 });
});


describe("required callback number and complete consultant email",()=>{
 it("rejects missing or invalid phone before persisting, calculating or sending",async()=>{
  for(const [index,phone] of [undefined,"","123","robot"].entries()){
   const response=await POST(request({...submission,phone},`invalid-phone-${index}`));
   expect(response.status).toBe(422);expect((await response.json()).fields.phone).toBeTruthy();
  }
  expect(mocks.create).not.toHaveBeenCalled();expect(mocks.email).not.toHaveBeenCalled();expect(mocks.notify).not.toHaveBeenCalled();
 });
 it("sends the detailed copy privately to the assigned consultant without fiscal data in the generic lead",async()=>{
  const response=await POST(request({...submission,email:"full-report@example.invalid",phone:"+351912345678",obras:"7000",bestTime:"À tarde"},"full-consultant-copy"));
  expect(response.status).toBe(200);expect(mocks.email).toHaveBeenCalledTimes(2);
  const copy=mocks.email.mock.calls[1][0];
  expect(copy).toMatchObject({agentId:submission.ref,privateReport:true});
  for(const value of ["+351912345678","full-report@example.invalid","7000","À tarde","ESTIMATIVA","https://housepro.pt/app/leads/saved-id"])expect(copy.text).toContain(value);
  expect(copy.html).toContain("DADOS DO CLIENTE");expect(mocks.notify).not.toHaveBeenCalled();
  const saved=mocks.create.mock.calls[0][0];expect(saved.contact).toBe("+351912345678");expect(saved.message).not.toContain("7000");
 });
});
