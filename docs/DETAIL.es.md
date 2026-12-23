![Un coordinador asigna tareas por rol a ejecutores en paralelo sobre un tablón compartido, con verificación independiente antes de la entrega final.](preview.svg)

### 1. Dos formas de empezar

- **Comando `/swarm` bajo demanda**: Envía `/swarm <tarea>` en el chat (usa `/swarm start <tarea>` si el texto empieza con palabras de subcomando como `board`, `status` o `stop`; puedes adjuntar archivos o imágenes en el mismo envío), o inicia desde la pestaña vacía **Whale Pod** de la sesión. Si la tarea coincide con un preajuste activo y la asignación automática está habilitada, el equipo se despliega al instante; de lo contrario, el coordinador divide el objetivo y arma el equipo.
- **Interruptor permanente en el selector de modelos**: Abre el **selector de modelos** debajo del cuadro de texto y activa **Enable Whale Pod cooperation**. Las nuevas tareas abrirán automáticamente un tablón: si coincide un preajuste, recomendará la alineación candidata al coordinador para que asigne según convenga, sin abrir rondas innecesarias ante preguntas cotidianas o respuestas breves como «continúa». Desactivarlo no interrumpe una ronda en curso.

### 2. Roles diferenciados y ciclo de verificación

1. **Coordinador** (`@coordinator`): Dirige el desglose global y el cierre final. Define límites claros de responsabilidad y rutas de archivos sin solapamiento para cada ejecutor, y realiza la comprobación integrada y el resumen cuando todo supera la verificación.
2. **Ejecutores** (`@frontend`, `@backend`, `@debugger`, `@tester`, `@docs`, etc.): Avanzan en paralelo en contextos aislados y publican **informes** numerados en el tablón (los informes cercanos en el tiempo se agrupan brevemente antes de despertar al coordinador).
3. **Verificadores independientes** (`@verifier-*`): Comprueban cada informe frente a los criterios de aceptación y registran **aprobado** (`pass`) o **cambios solicitados** (`changes`); la ronda no finaliza hasta que todas las entregas activas quedan aprobadas.

### 3. Configuración de preajustes, modelos y esfuerzo de razonamiento

En **Configuración → Whale Pod** puedes adaptar el flujo multiagente a cada tipo de trabajo:

- **Preajustes integrados y personalizados**: Elige entre seis plantillas listas para usar —**Lean delivery** (desarrollo + pruebas), **Full-stack team** (frontend + backend + pruebas + revisión), **Frontend experience**, **Quality delivery** (con auditoría de seguridad), **Docs and research** y **Maintenance** (depuración + refactorización + regresión)— o crea tus propias reglas combinando 10 roles especializados por tipo de tarea o palabras clave.
- **Modelo y esfuerzo de razonamiento por rol**: Define un modelo común para el equipo o **asigna proveedor, modelo y esfuerzo de razonamiento específicos a cada rol**; por ejemplo, un modelo de razonamiento profundo con esfuerzo alto para depuración o revisión de código, y un modelo rápido para ajustes ligeros o documentación. Si se deja en blanco, se hereda el modelo de la sesión o el predeterminado de subagentes.
- **Control de escala y seguridad**: Ajusta el **máximo de ejecutores por ronda**, el intervalo de supervisión en silencio y la **lista negra de modelos**.

### 4. Gestión visual de tareas y tablón de debate

Abre la pestaña **Whale Pod** en la cabecera o barra lateral de la sesión para seguir e intervenir en cuatro vistas:

- **Overview**: Muestra el objetivo, el progreso total, el siguiente paso pendiente y la cadena **Tarea · Informe · Revisión** de cada miembro, con copia rápida de resumen y exportación de acta (además del árbol de tareas si el complemento **Cronología** está activo).
- **Board**: Todas las asignaciones, informes y revisiones quedan registradas públicamente por `#número` con filtro por miembro o texto. El cuadro inferior ofrece dos modos:
  - **Public post**: Publica en el tablón y despierta destinatarios con `@miembro` (o `@grupo`, `@workers`, `@verifiers`, `@all`);
  - **Direct message**: Envía indicaciones privadas a un miembro ya iniciado sin escribir en el tablón público.
- **Members**: Consulta el avatar de personaje, estado en vivo, modelo y esfuerzo de razonamiento de cada rol; reanuda en un clic miembros pausados por cuota o red, actualiza su encargo o retíralos.
- **Graph**: Visualiza nodos y enlaces de delegación, menciones y relaciones de verificación, con reproducción histórica paso a paso y modo de pantalla completa.

### 5. Referencia rápida de comandos y requisitos

| Comando | Descripción |
| --- | --- |
| `/swarm <tarea>` / `/swarm start <tarea>` | Iniciar una nueva ronda de colaboración Whale Pod |
| `/swarm board [desdeN.º] [@miembro]` | Ver mensajes del tablón en el chat (desde `#n.º` o filtrando por `@miembro`) |
| `/swarm status` | Consultar el estado de los miembros y el progreso de verificación |
| `/swarm post @miembro <mensaje>` | Publicar en el tablón y despertar al miembro o grupo mencionado |
| `/swarm tell @miembro <mensaje>` | Enviar un mensaje privado a un miembro ya iniciado |
| `/swarm revise @miembro <nuevaTarea>` | Actualizar las instrucciones de un miembro y exigir nueva verificación |
| `/swarm model @miembro <proveedor> <modelo>` | Cambiar el modelo de un miembro en espera o en pausa |
| `/swarm remove @miembro` / `/swarm stop` | Retirar un miembro o detener la ronda actual (el tablón queda en solo lectura) |
| `/swarm help` | Mostrar la ayuda completa de comandos |

**Requisitos previos:**
- **Repositorio Git para tareas que editan archivos**: La edición paralela usa árboles de trabajo de Git para aislar los archivos asignados a cada rol; las consultas, investigaciones o análisis de solo lectura no requieren Git.
- **Autorización para modelos explícitos**: Los modelos heredados funcionan directamente. Si asignas modelos específicos a determinados roles, autorízalos previamente en **Complementos → Subagentes**.
