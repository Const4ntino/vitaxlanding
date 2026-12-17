# Activación del Libro de Reclamaciones

1. Ejecutar la migración en el SQL Editor y registrar la sede con sus datos reales. La URL debe identificar una versión publicada de la política. La hoja toma una copia de los datos de la sede al registrarse.

   ~~~sql
   insert into libro_privado.sede
     (sede_codigo, razon_social, ruc, direccion, politica_url, politica_version)
   values
     ('WEB', '<razón social>', '<RUC de 11 dígitos>', '<domicilio del establecimiento>',
      'https://<dominio>/privacidad/libro-v1', 'v1');
   ~~~

2. Configurar los secretos de la función mediante el panel de Supabase. SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los proporciona el entorno alojado. SITE_ORIGIN es el origen exacto de la landing, incluido https y sin barra final. R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_BUCKET corresponden a un bucket dedicado con acceso de lectura y escritura de objetos. Desactivar el acceso público por r2.dev y dominios personalizados. GOOGLE_APP_PASSWORD es la contraseña de aplicación de vitaxsoluciones@gmail.com. RETRY_SECRET debe ser aleatorio y confidencial. TRUSTED_IP_HEADER es opcional y solo corresponde cuando el proxy sobrescribe esa cabecera con una única IP verificada.
3. Desplegar con `supabase functions deploy libro --project-ref <referencia>` desde la raíz. En el meta libro-endpoint de index.html colocar https://<referencia>.supabase.co/functions/v1/libro. La landing solo necesita esta URL.
4. En Supabase Cron programar cada minuto un POST a https://<referencia>.supabase.co/functions/v1/libro/reintentar con cabecera Authorization: Bearer <RETRY_SECRET>. Usar Vault para guardar ese secreto. El proceso atiende también las inserciones directas de anon/authenticated. Ajustar capacidad a la carga y vigilar la antigüedad de hojas pendientes. Un fallo tras la aceptación SMTP y antes de actualizar PostgreSQL puede repetir el correo. El indicador acredita aceptación SMTP, no lectura ni entrega final.
5. Validar con una presentación de prueba en un proyecto de ensayo, descargar/imprimir la hoja, comparar SHA-256 con el objeto R2 y comprobar recepción y reintento. Para administrar usar app_metadata.role = admin asignado desde un entorno privilegiado. Controlar los vencimientos y registrar observaciones, comunicación y respuesta efectiva. Revisar feriados extraordinarios en libro_privado.feriados antes de que afecten el cómputo.
6. Publicar el aviso oficial del libro y la política real con titular, domicilio, finalidad, banco de datos, campos obligatorios y consecuencias, destinatarios, transferencias, conservación y canal de derechos ARCO. Validar la inscripción del banco, los contratos de los encargados y la conservación en PostgreSQL, R2 y copias de seguridad. El bloqueo de borrado operativo requiere un procedimiento autorizado de disposición al concluir la finalidad y las obligaciones de conservación.

Referencias: [Anexo I y modificatoria](https://www.gob.pe/institucion/pcm/normas-legales/3346742-101-2022-pcm), [Indecopi](https://consumidor.gob.pe/libro-de-reclamaciones/), [Reglamento de protección de datos](https://www.gob.pe/institucion/anpd/normas-legales/6554453-16-2024-jus).
