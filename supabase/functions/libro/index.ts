import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { S3Client, PutObjectCommand, GetObjectCommand } from "npm:@aws-sdk/client-s3@3.828.0";
import mail from "npm:nodemailer@7.0.12";
import pdfMake from "npm:pdfmake@0.2.20/build/pdfmake.js";
import fonts from "npm:pdfmake@0.2.20/build/vfs_fonts.js";
import { Buffer } from "node:buffer";
import { isIP } from "node:net";
import { z } from "npm:zod@3.25.76";

pdfMake.addVirtualFileSystem(fonts);
const env = (name: string) => Deno.env.get(name) || "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sender = "vitaxsoluciones@gmail.com";
const r2 = new S3Client({ region: "auto", endpoint: "https://" + env("R2_ACCOUNT_ID") + ".r2.cloudflarestorage.com",
  credentials: { accessKeyId: env("R2_ACCESS_KEY_ID"), secretAccessKey: env("R2_SECRET_ACCESS_KEY") } });
const str = (max: number) => z.string().trim().min(1).max(max);
const form = z.object({
  id: z.string().uuid(), consumidor_nombre: str(200), consumidor_domicilio: str(500),
  consumidor_tipo_doc: z.enum(["DNI","CE","PASAPORTE","RUC"]), consumidor_num_doc: str(24).regex(/^[A-Za-z0-9-]+$/),
  consumidor_telefono: z.string().regex(/^[+0-9() -]{5,30}$/).nullable(), consumidor_email: str(254).email(),
  es_menor_edad: z.boolean(), representante_nombre: str(200).nullable(), tipo_bien: z.enum(["PRODUCTO","SERVICIO"]),
  monto_reclamado: z.number().finite().min(0).max(999999999999.99).multipleOf(0.01).nullable(), descripcion_bien: str(4000),
  tipo_registro: z.enum(["RECLAMO","QUEJA"]), detalle_reclamacion: str(8000), pedido_consumidor: str(4000),
  acepto_politica_privacidad: z.literal(true), conformidad_hoja: z.literal(true),
}).strict().refine(v => !v.es_menor_edad || !!v.representante_nombre)
.refine(v => v.consumidor_tipo_doc==="DNI" ? /^\d{8}$/.test(v.consumidor_num_doc) :
  v.consumidor_tipo_doc!=="RUC" || /^\d{11}$/.test(v.consumidor_num_doc));
type Hoja = z.infer<typeof form> & {
  correlativo:string; fecha_registro:string; fecha_limite_sla:string; razon_social:string; ruc:string;
  direccion:string; sede_codigo:string; r2_constancia_key:string|null; r2_constancia_sha256:string|null; constancia_enviada_email:boolean;
};
async function generar(h:Hoja): Promise<Buffer> {
  const fecha = new Date(h.fecha_registro);
  const section = (text:string) => ({text,bold:true,margin:[0,12,0,4],color:"#24569a"});
  const data = (label:string, value:unknown) => ({text:[{text:label+" · ",bold:true},String(value??"Sin indicar")],margin:[0,2,0,2]});
  const content = [
    "LIBRO DE RECLAMACIONES", {text:"Hoja de reclamación "+h.correlativo,fontSize:19,bold:true},
    data("Fecha y hora (Lima)",fecha.toLocaleString("es-PE",{timeZone:"America/Lima"})),
    h.razon_social+" · RUC "+h.ruc, h.direccion+" · Sede "+h.sede_codigo,
    section("1. Identificación del consumidor reclamante"),data("Nombre",h.consumidor_nombre),
    data("Domicilio",h.consumidor_domicilio),data(h.consumidor_tipo_doc,h.consumidor_num_doc),
    data("Teléfono",h.consumidor_telefono),data("Correo electrónico",h.consumidor_email),
    data("Padre, madre o representante",h.es_menor_edad?h.representante_nombre:"No aplica"),
    section("2. Identificación del bien contratado"),h.tipo_bien,data("Monto reclamado (S/)",h.monto_reclamado),data("Descripción",h.descripcion_bien),
    section("3. Detalle de la reclamación y pedido del consumidor"),h.tipo_registro,data("Detalle",h.detalle_reclamacion),data("Pedido",h.pedido_consumidor),
    data("Conformidad electrónica del consumidor",h.consumidor_nombre),
    section("4. Observaciones y acciones adoptadas por el proveedor"),"Pendiente de atención al registrar la hoja.",
    data("Fecha de comunicación y firma del proveedor","Pendientes"),data("Fecha límite de respuesta",h.fecha_limite_sla),
    section("Información al consumidor"),"Reclamo: disconformidad con el producto o servicio. Queja: disconformidad ajena al producto o servicio, o malestar por la atención recibida.",
    "Puede acudir a otras vías de solución de controversias o denunciar ante Indecopi sin presentar previamente esta hoja.",
    "El proveedor debe responder el reclamo o queja en un máximo de 15 días hábiles improrrogables.",data("Destinatario","Consumidor")
  ];
  return await new Promise(resolve=>pdfMake.createPdf({info:{creationDate:fecha},content,defaultStyle:{fontSize:10}}).getBuffer(resolve));
}
async function actualizar(id:string, values:Record<string,unknown>) {
  const {error}=await db.from("reclamaciones").update(values).eq("id",id).select("id").single();
  if(error) throw Error("audit");
}
async function hash(pdf:Buffer) {
  return Buffer.from(await crypto.subtle.digest("SHA-256",new Uint8Array(pdf))).toString("hex");
}
async function entregar(h:Hoja) {
  const objeto={Bucket:env("R2_BUCKET"),Key:h.r2_constancia_key || "constancias/"+h.id+".pdf"};
  let pdf:Buffer;
  if(h.r2_constancia_key) {
    const {Body}=await r2.send(new GetObjectCommand(objeto));
    pdf=Buffer.from(await Body!.transformToByteArray());
    if(await hash(pdf)!==h.r2_constancia_sha256) throw Error("integridad");
  } else pdf=await generar(h);
  let enviado=h.constancia_enviada_email;
  if(!enviado) {
    const {data:turno,error}=await db.rpc("libro_reservar",{hoja:h.id,turno:crypto.randomUUID()});
    if(!error && turno) try {
      if(!h.r2_constancia_key) {
        const suma=await hash(pdf);
        await r2.send(new PutObjectCommand({...objeto,Body:pdf,ContentType:"application/pdf"}));
        await actualizar(h.id,{r2_constancia_key:objeto.Key,r2_constancia_sha256:suma});
      }
      const smtp=mail.createTransport({host:"smtp.gmail.com",port:465,secure:true,connectionTimeout:10000,socketTimeout:20000,
        auth:{user:sender,pass:env("GOOGLE_APP_PASSWORD")}});
      await smtp.sendMail({from:sender,to:{name:"",address:h.consumidor_email},subject:"Constancia "+h.correlativo,
        text:"Adjuntamos su hoja de reclamación. Fecha límite de respuesta: "+h.fecha_limite_sla,
        messageId:"<"+h.id+"@vitax.pe>",attachments:[{filename:h.correlativo+".pdf",content:pdf}]});
      await actualizar(h.id,{constancia_enviada_email:true}); enviado=true;
    } catch { console.error("Entrega pendiente",h.correlativo); }
  }
  return {correlativo:h.correlativo,fecha_limite_sla:h.fecha_limite_sla,enviado,pdf:pdf.toString("base64")};
}
Deno.serve(async req=>{
  const headers={"Access-Control-Allow-Origin":env("SITE_ORIGIN"),"Access-Control-Allow-Headers":"content-type, authorization",
    "Access-Control-Allow-Methods":"GET,POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
  const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
  if(req.method==="OPTIONS") return new Response(null,{headers});
  try {
    if(req.method==="GET") {
      const {data,error}=await db.rpc("libro_sede");
      return error||!data?reply({error:"Sede pendiente de configuración"},503):reply(data);
    }
    if(req.method!=="POST") return reply({},405);
    if(new URL(req.url).pathname.endsWith("/reintentar")) {
      if(!env("RETRY_SECRET") || req.headers.get("Authorization")!=="Bearer "+env("RETRY_SECRET")) return reply({},403);
      const {data,error}=await db.rpc("libro_pendientes");
      if(error) throw error;
      await Promise.allSettled(data.map((h:Hoja)=>entregar(h)));
      return reply({revisadas:data.length});
    }
    let body;
    try { body=await req.json(); } catch {return reply({error:"JSON inválido"},400);}
    const valid=form.safeParse(body);
    if(!valid.success) return reply({error:"Revise los datos de la hoja",campos:valid.error.issues.map(i=>i.path.join("."))},422);
    const input=valid.data;
    const ipHeader=env("TRUSTED_IP_HEADER");
    const ip=ipHeader ? req.headers.get(ipHeader)?.trim() : null;
    let {data,error}=await db.from("reclamaciones").insert({...input,ip_origen:ip&&isIP(ip)?ip:null}).select().single();
    if(error?.code==="23505") {
      ({data,error}=await db.from("reclamaciones").select().eq("id",input.id).single());
      if(error || !data || Object.entries(input).some(([k,v])=>data[k]!==v)) return reply({error:"Conflicto con una presentación anterior"},409);
    }
    if(error) return reply({error:"No se pudo registrar la hoja"},error.code==="23514"?422:503);
    return reply(await entregar(data),201);
  } catch {return reply({error:"Servicio temporalmente indisponible. Reintente con la misma hoja."},503);}
});
