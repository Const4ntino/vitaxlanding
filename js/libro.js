(() => {
  const find = id => document.getElementById(id);
  const endpoint = document.querySelector('meta[name="libro-endpoint"]').content;
  async function fetchSede() {
    if (!endpoint) throw Error("Sede sin configurar");
    const res = await fetch(endpoint);
    if (!res.ok) throw Error("Sede no disponible");
    return res.json();
  }
  function fillPolicySede(content, sede) {
    const ruc = content.querySelector("[data-libro-ruc]");
    if (ruc && sede.ruc) {
      ruc.textContent = sede.ruc;
      ruc.closest("[data-libro-identificacion]").hidden = false;
    }
    if (sede.direccion) {
      for (const element of content.querySelectorAll("[data-libro-domicilio]")) {
        element.textContent = sede.direccion;
      }
    }
  }
  const documentPolicy = find("libro-politica-texto");
  if (documentPolicy) {
    fetchSede().then(sede => fillPolicySede(documentPolicy, sede)).catch(() => {});
    return;
  }

  const form = find("libro-form");
  const fields = form.elements;
  const submit = form.querySelector('button[type="submit"]');
  const status = find("libro-estado");
  const connection = find("libro-conexion");
  const retry = find("libro-reintentar");
  const policy = find("libro-politica-v1");
  const policyContent = policy.querySelector(".libro-politica__content");
  const policyPage = find("libro-politica-enlace").href;
  const openPolicy = find("libro-politica-abrir");
  let policyLoad;
  let sede;
  async function loadPolicy() {
    const res = await fetch(policyPage, { mode: "same-origin", redirect: "error" });
    if (!res.ok) throw Error("Política no disponible");
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const text = doc.getElementById("libro-politica-texto");
    if (!text) throw Error("Texto de la política no disponible");
    if (sede) fillPolicySede(text, sede);
    policyContent.replaceChildren(...text.childNodes);
  }
  function showPolicy(animate = false) {
    if (policy.open) return;
    policy.toggleAttribute("data-animate", animate);
    policy.showModal();
    policyContent.scrollTop = 0;
    policyLoad ??= loadPolicy().catch(() => { policyLoad = undefined; });
  }
  function showLinkedPolicy() {
    if (location.hash === "#" + policy.id) showPolicy();
  }
  openPolicy.addEventListener("click", event => showPolicy(event.detail > 0));
  find("libro-politica-cerrar").addEventListener("click", () => policy.close());
  policy.addEventListener("close", () => openPolicy.focus());
  addEventListener("hashchange", showLinkedPolicy);
  showLinkedPolicy();
  const key = crypto.randomUUID();
  let widgetId;
  let sending = false;
  async function prepareVerification(sitekey) {
    if (!sitekey) throw Error("Falta configurar la verificación del libro.");
    if (!window.turnstile) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(Error("No se pudo cargar la verificación. Vuelve a intentarlo."));
        };
        document.head.append(script);
      });
    }
    if (widgetId !== undefined) window.turnstile.remove(widgetId);
    widgetId = window.turnstile.render("#libro-verificacion", {
      sitekey,
      action: "registro_libro",
      size: find("libro-verificacion").clientWidth < 300 ? "compact" : "flexible",
      "response-field": false,
      callback: () => {
        submit.disabled = sending;
        retry.hidden = true;
        connection.textContent = "";
      },
      "expired-callback": () => { submit.disabled = true; },
      "error-callback": () => {
        submit.disabled = true;
        connection.textContent = "No se pudo verificar el formulario. Vuelve a intentarlo.";
        retry.hidden = false;
      },
    });
  }
  async function loadSede() {
    retry.hidden = true;
    if (endpoint) connection.textContent = "Cargando datos del establecimiento…";
    try {
      sede = await fetchSede();
      const sedeInfo = find("libro-sede");
      sedeInfo.textContent = [sede.razon_social, "RUC " + sede.ruc, sede.direccion, "Sede " + sede.sede_codigo].join(" · ");
      sedeInfo.hidden = false;
      fillPolicySede(policyContent, sede);
      connection.textContent = "";
      try {
        await prepareVerification(sede.turnstile_site_key);
      } catch (error) {
        connection.textContent = error.message;
        retry.hidden = false;
      }
    } catch {
      connection.textContent = "Libro temporalmente no disponible. Contacta a vitaxsoluciones@gmail.com.";
      retry.hidden = !endpoint;
    }
  }
  retry.addEventListener("click", loadSede);
  loadSede();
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
    if (submit.disabled) return;
    const payload = Object.fromEntries(new FormData(form));
    for (const name of ["es_menor_edad","acepto_politica_privacidad","conformidad_hoja"]) payload[name] = fields[name].checked;
    payload.representante_nombre = payload.es_menor_edad ? payload.representante_nombre : null;
    payload.consumidor_telefono ||= null;
    payload.monto_reclamado = payload.monto_reclamado === "" ? null : Number(payload.monto_reclamado);
    const token = window.turnstile.getResponse(widgetId);
    if (!token) {
      submit.disabled = true;
      window.turnstile.reset(widgetId);
      return;
    }
    sending = true;
    submit.disabled = true;
    status.textContent = "Registrando tu hoja…";
    try {
      const res = await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","X-Libro-Verificacion":token},body:JSON.stringify({...payload,id:key})});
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
      sending = false;
      window.turnstile.reset(widgetId);
    }
  };
})();
