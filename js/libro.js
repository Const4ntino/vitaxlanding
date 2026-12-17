(() => {
  const find = id => document.getElementById(id);
  const form = find("libro-form");
  const fields = form.elements;
  const submit = form.querySelector("button");
  const status = find("libro-estado");
  const endpoint = document.querySelector('meta[name="libro-endpoint"]').content;
  const key = crypto.randomUUID();
  let ready = false;
  find("libro-panel").addEventListener("toggle", async event => {
    if (!event.target.open || ready) return;
    try {
      if (!endpoint) throw Error();
      const res = await fetch(endpoint);
      if (!res.ok) throw Error();
      const sede = await res.json();
      find("libro-sede").textContent = [sede.razon_social, "RUC " + sede.ruc, sede.direccion, "Sede " + sede.sede_codigo].join(" · ");
      find("libro-politica").href = sede.politica_url;
      submit.disabled = false;
      ready = true;
      status.textContent = "";
    } catch { status.textContent = "Libro temporalmente indisponible. Contacta a vitaxsoluciones@gmail.com."; }
  });
  fields.es_menor_edad.onchange = () => {
    const menor = fields.es_menor_edad.checked;
    find("libro-representante").hidden = !menor;
    fields.representante_nombre.required = menor;
  };
  const documentPattern = () => {
    fields.consumidor_num_doc.pattern = ({DNI:"[0-9]{8}", RUC:"[0-9]{11}"})[fields.consumidor_tipo_doc.value] || "[A-Za-z0-9\\-]{1,24}";
  };
  fields.consumidor_tipo_doc.onchange = documentPattern;
  documentPattern();
  form.onsubmit = async event => {
    event.preventDefault();
    if (!ready || submit.disabled) return;
    const payload = Object.fromEntries(new FormData(form));
    for (const name of ["es_menor_edad","acepto_politica_privacidad","conformidad_hoja"]) payload[name] = fields[name].checked;
    payload.representante_nombre = payload.es_menor_edad ? payload.representante_nombre : null;
    payload.consumidor_telefono ||= null;
    payload.monto_reclamado = payload.monto_reclamado === "" ? null : Number(payload.monto_reclamado);
    submit.disabled = true;
    status.textContent = "Registrando tu hoja…";
    try {
      const res = await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,id:key})});
      const result = await res.json();
      if (!res.ok) throw Error([result.error,...(result.campos || [])].join(" "));
      const bytes = Uint8Array.from(atob(result.pdf), c => c.charCodeAt(0));
      const link = find("libro-pdf");
      link.href = URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
      link.download = result.correlativo + ".pdf";
      link.hidden = false;
      form.hidden = true;
      status.textContent = "Hoja " + result.correlativo + " registrada. Fecha límite: " + result.fecha_limite_sla +
        (result.enviado ? ". Constancia enviada por correo." : ". Envío por correo pendiente. Ya puedes descargar tu copia.");
      link.focus();
    } catch (error) {
      status.textContent = error.message + ". Puedes reintentar desde esta hoja.";
      submit.disabled = false;
    }
  };
})();
