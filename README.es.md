<p align="center"><img src="docs/img/banner.svg" alt="Fishtrap 忘言 — cuando tienes el sentido, olvida las palabras" width="100%"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <b>Español</b> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Código bajo licencia MIT" src="docs/img/badge-code.svg"></a>
  <a href="DATA-SOURCES.md"><img alt="Datos: CC BY-SA 4.0 y otras" src="docs/img/badge-data.svg"></a>
  <img alt="Chrome Manifest V3" src="docs/img/badge-chrome.svg">
  <img alt="Sin cuenta, sin servidor, sin telemetría" src="docs/img/badge-telemetry.svg">
</p>

> 荃者所以在鱼，得鱼而忘荃……言者所以在意，得意而忘言。
> *La nasa existe por el pez; cuando tienes el pez, puedes olvidar la nasa. Las palabras existen por el sentido; cuando tienes el sentido, puedes olvidar las palabras.*
> — Zhuangzi, siglo IV a. C.

**Fishtrap (忘言) es una extensión de Chrome para una lectura con base científica en la era de la IA.** Hoy un modelo puede leerlo todo por ti. Fishtrap apuesta por lo contrario: sigues leyendo tú, con exactamente la ayuda que la investigación ha demostrado eficaz, y ni un punto más. Ayuda en dos escalas.

- **Dentro de la frase (páginas en inglés).** Mientras lees artículos científicos, noticias, documentación y ensayos, coloca una pequeña glosa en chino junto a las pocas palabras que probablemente no conoces, y nada junto a las que sí. Cuando aprendes una palabra, su glosa desaparece.
- **A lo largo de la página (cualquier artículo, en inglés o en chino).** Una ficha de página generada por IA te dice en una línea qué sostiene el texto, y después sus puntos clave, su estructura y qué párrafos merecen una lectura detenida —cada uno enlazado con su origen—, para que decidas con qué profundidad leer antes de invertir una hora.

Ambas siguen una sola regla: la herramienta pone el andamio y quien lee eres tú. Su objetivo es volverse innecesaria, palabra a palabra.

> **Nota:** hoy las glosas y la interfaz están en chino: Fishtrap se construyó primero para lectores sinohablantes. El modelo del lector no depende del idioma; las tablas para hispanohablantes están en la hoja de ruta (véase [Visión](#visión)).

<p align="center"><img src="docs/img/demo.gif" alt="Demostración: una página, la misma página con glosas, la ficha de una palabra, marcarla como conocida, la glosa desaparece y, al final, una tarjeta de lectura de IA en un artículo real" width="820"></p>

## Por qué existe

Antes, leer era la única forma de entrar en un texto. Hoy un modelo lo resume todo en segundos, y lo más fácil es dejar de leer. El resumen es útil; lo que se pierde es todo lo que habrías construido leyendo el texto tú mismo: el vocabulario, el argumento sostenido en la cabeza, el criterio para saber qué merecía tu tiempo.

Fishtrap es una respuesta a esa deriva. Se pregunta qué ayuda necesita de verdad un lector, toma la respuesta de la investigación y no de lo que un modelo casualmente sabe hacer, y da esa ayuda y nada más. Dos casos importan sobre todo.

### Leer inglés como segunda lengua

Suele ofrecer tres malas opciones.

| Lo que se hace | Lo que cuesta |
|---|---|
| **Buscar cada palabra** | Cada consulta te saca de la frase que tenías en la cabeza. A la quinta ya has perdido el párrafo. |
| **Traducir la página entera** | Entiendes el contenido y no practicas nada. El inglés nunca entra en tu cabeza. |
| **Seguir y adivinar** | Funciona cuando conoces casi todas las palabras. Por debajo de eso, la comprensión se derrumba, y con ella el placer. |

Fishtrap toma un cuarto camino: **quedarse en el texto original y quitar solo el obstáculo.** Una glosa de dos caracteres junto a *ephemeral* te cuesta una fracción de segundo, mantiene la frase intacta y te deja todas las demás palabras para leerlas por tu cuenta.

### Leer cualquier cosa, cuando el resumen está a un clic

Un resumen responde a «¿qué dice?» y elimina en silencio otra pregunta: «¿debo leerlo, y con cuánta atención?». Las fichas de página de Fishtrap están hechas para esa segunda pregunta. Dan una línea, los puntos clave, el esquema y una guía de lectura detenida, y cada elemento enlaza con el párrafo del que procede, de modo que la ficha te envía *hacia* el texto en lugar de sustituirlo. Funciona igual con artículos en chino y en inglés.

## Qué ofrece

**Glosas elegidas para ti, no para un estudiante promedio.** Un modelo del lector estima, palabra por palabra, la probabilidad de que *tú* la conozcas. Una prueba adaptativa de dos minutos le da un punto de partida; cada consulta y cada «ya la conozco» lo afinan. Dos lectores ante la misma página ven glosas distintas.

<p align="center"><img src="docs/img/notes.png" alt="Una página con pequeñas glosas en chino tras las palabras difíciles" width="760"></p>

**El significado correcto para esta frase.** Un diccionario incluido da una glosa instantánea sin conexión alguna. Si añades la clave de tu propio modelo, cada glosa se comprueba contra la frase en la que está y se corrige cuando la acepción por defecto del diccionario no encaja.

**Una ficha cuando quieres más.** Haz clic en cualquier palabra para ver la pronunciación, todas las acepciones, la lectura a nivel de frase y *por qué se eligió esa palabra*. Pulsa `a` para «ya la conozco» y `d` para «muéstramela más a menudo».

<p align="center"><img src="docs/img/word-card.png" alt="La ficha de una palabra" width="760"></p>

**Fichas de página: decide con qué profundidad leer antes de empezar.** En artículos y trabajos científicos, una pequeña pestaña ofrece cuatro profundidades —una línea, puntos clave, esquema, lectura detenida— y cada punto enlaza con el párrafo del que procede.

<p align="center"><img src="docs/img/page-card.png" alt="Una ficha de página sobre un artículo real" width="760"><br><sub>Artículo mostrado: «Zhuangzi (book)», Wikipedia, CC BY-SA 4.0. La ficha la generó el modelo del propio lector.</sub></p>

**Tu vocabulario te sigue a las páginas en chino.** Cuando lees en chino, algunas palabras que consultaste hace poco aparecen junto a sus equivalentes: un recordatorio ligero y espaciado (como máximo tres por página, una vez al día por palabra).

**Privado por construcción.** Sin cuenta, sin servidor nuestro, sin telemetría. Tus palabras, tu calibración y tu clave se quedan en tu navegador. No se envía nada a ninguna parte hasta que configuras un modelo, y entonces solo a la dirección que escribiste.

También incluye: traducción de página completa bajo demanda, traducción de subtítulos existentes en vídeos, un lector de PDF independiente con traducción en paralelo, y exportación, importación y borrado de todos tus datos.

## La idea en una imagen

<p align="center"><img src="docs/img/fade.svg" alt="La glosa se desvanece a medida que la palabra se vuelve familiar" width="860"></p>

La mayoría de las herramientas de aprendizaje miden el éxito por cuánto las usas. Fishtrap lo mide por cuánto menos la necesitas. Una glosa que sigue ahí después de que has aprendido la palabra no es ayuda; es ruido.

## La ciencia detrás

Construimos la herramienta más pequeña coherente con lo que se sabe sobre cómo los adultos adquieren palabras.

### 1 · El vocabulario crece sobre todo leyendo, poco a poco

La mayoría de las palabras que conoce un adulto instruido no se le enseñaron: las recogió del contexto en miles de encuentros [[1]](#referencias). En una segunda lengua, una sola lectura enseña solo una pequeña parte de las palabras desconocidas: un metaanálisis de 2023 sobre aprendizaje incidental a partir de input centrado en el significado halló una retención media del 9–18 % de las palabras objetivo en pruebas inmediatas y del 6–17 % en diferidas [[2]](#referencias). Leer funciona despacio; por eso importa el *volumen*, y todo lo que te mantenga leyendo [[3]](#referencias).

### 2 · Pero solo si el texto se puede leer

La comprensión depende de forma abrupta de la proporción de palabras que conoces. Los estudios clásicos sitúan la lectura cómoda sin ayuda en torno al 98 % de las palabras del texto, con el 95 % como mínimo [[4]](#referencias)[[5]](#referencias); el umbral exacto se discute, la dirección no. Al 90 %, cada línea trae una palabra desconocida.

### 3 · Una glosa es la intervención más pequeña que funciona

Una metarregresión de 42 estudios (359 tamaños del efecto, 3.802 aprendices) concluyó que leer con glosas produce más aprendizaje de vocabulario que leer sin ellas, en todos los niveles, y que las glosas en la primera lengua son al menos tan eficaces como las de la lengua meta [[6]](#referencias). En una comparación clásica, las glosas al margen produjeron más aprendizaje incidental que el acceso a un diccionario, sobre todo porque los lectores rara vez consultan [[7]](#referencias). Una glosa eleva de hecho tu cobertura de *este* texto del 90 % al 98 % sin cambiar una palabra.

### 4 · Reencontrar la palabra en frases nuevas la fija

El número de encuentros se correlaciona con el aprendizaje (r ≈ ,34 entre estudios) [[8]](#referencias), y los contextos variados construyen una representación más rica que una definición repetida. Por eso glosamos la web viva en lugar de repasar tarjetas: el próximo *ephemeral* llega en otro artículo.

### 5 · Qué ocurre en el cerebro

Tras unas tres exposiciones en frases informativas, la respuesta eléctrica del cerebro ante una palabra nueva ya no se distingue de la que da ante una conocida [[9]](#referencias); esa respuesta, la N400, indica con qué facilidad se integra en la frase el significado de una palabra [[10]](#referencias). Pero una huella reciente es frágil: los modelos actuales describen dos sistemas complementarios, un aprendizaje inicial rápido apoyado en el hipocampo y una integración lenta en el vocabulario neocortical a largo plazo, favorecida por el sueño [[11]](#referencias)[[12]](#referencias). En la práctica: **un primer contacto rápido y barato, y después muchos reencuentros espaciados a lo largo de los días.** La glosa aporta lo primero; tu lectura habitual, lo segundo.

### 6 · La ayuda que sobra se convierte en un coste

El apoyo que ayuda a un principiante empieza a *perjudicar* cuando ya no hace falta, porque la información redundante también hay que procesarla: es el efecto de inversión de la pericia [[13]](#referencias). Por eso la formulación original del andamiaje insiste en que el apoyo se retire al crecer la competencia [[14]](#referencias), y por eso Fishtrap tiene una regla fija: **no se debe mostrar la glosa de una palabra que conoces.**

### 7 · Así que la herramienta tiene que conocerte

Fishtrap usa la lógica de la teoría de respuesta al ítem [[15]](#referencias): cada palabra tiene una dificultad, cada lector una habilidad, y la probabilidad de conocer una palabra es una función logística de la diferencia. La estimación inicial procede de una prueba de vocabulario de sí/no con pseudopalabras para detectar a quien dice conocerlo todo, un formato validado en pruebas como LexTALE [[16]](#referencias). Después, cada consulta y cada «ya la conozco» es un dato más.

### 8 · Leer en la era de la IA: tres capas

Ahora que un modelo puede resumir o traducir cualquier cosa, leer es *opcional*, y lo opcional se pierde fácilmente. Las personas descargan trabajo cognitivo en las herramientas que tienen a mano [[17]](#referencias), y hay indicios tempranos de que apoyarse en un modelo para toda una tarea puede dejar menos huella en la persona [[18]](#referencias) (un preprint pequeño sobre escritura, no sobre lectura: una señal, no un veredicto).

Creemos que la pregunta útil no es «¿debe la IA leer por mí?», sino «¿en qué capa quiero ayuda?».

<p align="center"><img src="docs/img/levels.svg" alt="Cuatro profundidades de lectura" width="860"></p>

- **La capa de la palabra.** Quitar el obstáculo léxico y nada más: la glosa.
- **La capa de la frase.** Cuando una palabra tiene diez acepciones, un modelo elige la de esta frase; trabaja dentro de tu lectura, no la sustituye.
- **La capa del documento.** La distinción de Adler entre lectura de inspección y lectura analítica [[19]](#referencias) corresponde a las cuatro profundidades de una ficha de página: si vale la pena leerlo, qué sostiene, cómo está construido, qué párrafos debo leer yo. Cada punto remite a su párrafo de origen.

En todas las capas la máquina pone el andamio y el lector lee.

### Lo que la investigación no demuestra

Ningún estudio ha evaluado Fishtrap. Las afirmaciones anteriores se refieren a las glosas, al aprendizaje incidental y al apoyo adaptativo en general; no hemos realizado un ensayo que demuestre que los usuarios de Fishtrap aprenden más palabras. Lo que *sí* hemos medido se expone en la sección siguiente, con sus límites.

## Cómo funciona

<p align="center"><img src="docs/img/pipeline.svg" alt="Calibrar, elegir palabras, elegir el significado, soltar" width="860"></p>

**Un valor de dificultad para 88.000 palabras.** Para cada palabra pedimos a un modelo de lenguaje que estimara qué proporción de adultos chinos que han aprobado el CET-4 la conocería, en doce pasadas: tres sobre todo el vocabulario y nueve en las que se puntúan juntas palabras de nivel parecido (mezcladas con palabras raras, un modelo solo ordena las comunes de forma tosca). Las puntuaciones se suavizan con datos abiertos de frecuencia y niveles CEFR. En un conjunto de prueba independiente sobre el conocimiento de vocabulario de aprendices chinos, el resultado correlaciona 0,76 con la dificultad medida, frente a 0,61 de la frecuencia por sí sola.

**Un modelo del lector con dos números.** Tu habilidad general, y cuánto se inclina tu vocabulario hacia el inglés técnico: quien lee artículos de aprendizaje automático todo el día conoce *gradient* y *embedding* mucho antes que *rudder*.

<p align="center"><img src="docs/img/model.svg" alt="Probabilidad de conocer una palabra frente a su dificultad" width="860"></p>

```
P(conoces w) = σ( θ − 2·(g_w − ω·t_w) )        glosar w  ⇔  P ≤ 0,55
```

`g_w` es la dificultad general de la palabra, `t_w` cuánto más frecuente es en textos técnicos, `θ` tu habilidad y `ω` tu inclinación técnica, ambas estimadas por máximo a posteriori a partir de tus respuestas de calibración y de tu conducta al leer. Un registro por palabra prevalece sobre el modelo para todo lo que hayas consultado o marcado.

**Primero, la acepción más común.** Los diccionarios no ordenan las acepciones por frecuencia (en el nuestro, *calculus* → «cálculo renal» va primero). Para 19.530 palabras hicimos que un modelo eligiera la acepción más común *de la propia lista del diccionario* —nunca que escribiera una— en dos pasadas con las opciones barajadas, y conservamos solo las respuestas coincidentes.

**Después decide la frase.** Con un modelo configurado, se envían juntos la palabra, su frase y las candidatas del diccionario; la respuesta debe superar comprobaciones de formato, de candidata y de cita del original antes de sustituir a la vista previa. Un presupuesto móvil acota el coste en páginas largas, y los resultados se guardan en caché local durante 30 días.

**Nunca edita la página.** En páginas estáticas la glosa se inserta tras la palabra; en aplicaciones React, Vue y similares se dibuja en una capa aparte con la API CSS Highlight, de modo que los nodos de texto de la página quedan intactos y al copiar nunca aparece chino.

Más detalle: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (en chino) · fuentes de datos y licencias: [DATA-SOURCES.md](DATA-SOURCES.md).

**Qué hemos medido, y sus límites.** Tabla de dificultad frente a datos de pruebas con aprendices: Spearman 0,76 (741 palabras reservadas). Con las etiquetas de un lector —290 palabras en cinco pasajes, 61 desconocidas— el modelo ordena las desconocidas por delante de las conocidas con un AUC de 0,90. Es un solo lector: tómese como prueba de viabilidad, no como referencia.

## Instalación

Fishtrap es una extensión de Chrome (Manifest V3) y solo se ha probado en Chrome. Edge, Brave y otros navegadores basados en Chromium usan el mismo sistema de extensiones y deberían cargarla del mismo modo, pero no lo hemos verificado; Firefox y Safari aún no son compatibles.

**Desde una versión publicada (sin herramientas de compilación).** Descarga `fishtrap-x.y.z.zip` desde [Releases](../../releases), descomprímelo, abre `chrome://extensions`, activa el **Modo de desarrollador**, pulsa **Cargar descomprimida** y elige la carpeta.

**Desde el código fuente.**

```sh
npm ci
npm run prepare:resources   # descarga y verifica el diccionario (~66 MB) y genera los índices
```

Después carga la carpeta `extension/` del mismo modo. Requiere Node.js 22.13+ y Python 3.

## Configurar un modelo (opcional, tres pasos)

<img src="docs/img/popup.png" alt="La ventana emergente: modelo y clave" width="300" align="right">

Sin modelo ya tienes glosas de diccionario. Para que se comprueben frase a frase y para obtener fichas de página:

1. Haz clic en el icono de la extensión y elige una plataforma: DeepSeek, Alibaba Bailian, SiliconFlow, Zhipu, Moonshot, OpenRouter, OpenAI o cualquier dirección compatible con OpenAI (incluido tu propio Ollama).
2. Pega tu clave de API. Hay un enlace al lugar donde cada plataforma las emite.
3. Pulsa **保存并测试** (guardar y probar). Cuando indique que está conectado, has terminado.

El nombre del modelo viene rellenado; también puedes cargar la lista de modelos de la plataforma y elegir. Basta con la dirección base: `/v1/chat/completions` se completa solo.

Qué se envía a partir de entonces: la palabra que hay que comprobar con la frase que la rodea y, para las fichas de página, el texto de esa página; solo a la dirección que introdujiste. El coste habitual de un día de lectura con un modelo pequeño es de unos céntimos.

<br clear="right">

## Uso

| Tú haces | Fishtrap hace |
|---|---|
| Simplemente leer | Las palabras que probablemente no conoces llevan una pequeña glosa. Un `?` final indica que el diccionario tenía varias acepciones y ningún modelo ha confirmado una todavía. |
| Clic en una palabra glosada | Abre su ficha: significado en la frase, todas las acepciones, por qué se eligió. |
| Clic en una palabra sin glosa | Abre su ficha y, si permaneces 1,5 s, cuenta como consulta: esa palabra y otras parecidas se glosarán antes. |
| Pulsar `a` en una ficha, o doble clic en una glosa | «Ya la conozco». La glosa desaparece en todas partes y la estimación de tu nivel sube un poco. Deshacer es un clic. |
| Pulsar `d` en una ficha | «Muéstramela más a menudo». |
| Seleccionar un pasaje | Traduce la selección. |
| Pasar el ratón por la pestaña del borde derecho de un artículo | Abre la ficha de página. |

### Ejemplos

**Un artículo de tu propio campo.** Conoces la terminología, no el vocabulario académico general. Tras la calibración, Fishtrap aprende exactamente eso: deja en paz *stochastic* y *latent*; glosa *albeit*, *ostensibly* y *commensurate*. El esquema de la ficha de página te dice qué secciones leer con detenimiento.

**Las noticias de la mañana.** La política y la economía traen palabras que los manuales rara vez enseñan: *filibuster*, *incumbent*, *windfall*. El diccionario da una primera glosa al instante; tu modelo corrige *incumbent* de «obligatorio» a «titular del cargo» por la frase en la que aparece.

**Un ensayo largo.** A los veinte minutos has pulsado «ya la conozco» en seis palabras. Han desaparecido del resto del ensayo, y también de la lectura de mañana.

**Calibración.** Treinta palabras, sí o no, unos dos minutos. Cuatro de ellas no son palabras reales.

<p align="center"><img src="docs/img/calibrate.png" alt="La prueba de vocabulario" width="620"></p>

## Privacidad

- **Nada sale de tu equipo hasta que configuras un modelo.** Sin modelo no se hace ninguna petición.
- **Tu clave nunca toca una página web.** Vive en el almacenamiento propio de la extensión, que los scripts de las páginas no pueden leer, y nunca se escribe en las exportaciones.
- **No tenemos servidor.** No hay cuenta, ni sincronización, ni analítica. Las peticiones van directamente de tu navegador al proveedor que elegiste.
- **Puedes llevártelo todo.** Exporta, importa o borra todos los ajustes y registros de aprendizaje desde la página «mis datos».
- **No actúa en páginas sensibles.** Las fichas de página omiten direcciones privadas, páginas con campos de contraseña y sitios de correo y de pagos.

## En qué se diferencia

| | Traductores de página | Diccionarios emergentes | Resaltadores de palabras | Resumidores con IA | **Fishtrap** |
|---|---|---|---|---|---|
| Lees el texto original | No | Sí | Sí | No: lees el resumen | **Sí** |
| Sin interrupción por palabra | Sí | No | Sí | Sí | **Sí** |
| Se adapta a lo que *tú* sabes | No | No | Listas de nivel fijas | No | **Modelo por lector, actualizado mientras lees** |
| El significado encaja en la frase | A veces | Lo eliges tú | Rara vez | — | **Comprobado por tu propio modelo** |
| La ayuda se retira al aprender | No | — | Rara vez | No | **Por diseño** |
| Funciona sin cuenta ni servidor | Rara vez | A menudo | Rara vez | Rara vez | **Siempre** |
| Te devuelve al texto | No | — | — | Rara vez | **Cada punto enlaza con su párrafo** |

## Visión

La lectura con base científica en la era de la IA significa para nosotros una sola cosa: el uso más valioso de un modelo de lenguaje no es leer por las personas, sino hacer que la lectura real sea *posible* un poco antes y esté *mejor dirigida* de lo que lo estaría de otro modo, y después apartarse.

Hacia dónde va esto:

- **Más lenguas maternas.** El modelo del lector es independiente del idioma; la tabla de dificultad y las glosas no. Los lectores de inglés hispanohablantes, japoneses y coreanos son las siguientes tablas evidentes.
- **Evidencia.** Un estudio serio sobre si las glosas adaptativas que se desvanecen mejoran la retención frente a las estáticas. Preferimos saberlo a suponerlo.
- **Dificultad por acepción.** *Bank* es fácil; *bank* en «bank the fire» no lo es. La dificultad debería asociarse a los significados, no a las grafías.
- **Leer, no solo palabras.** Los conectores, los modismos y la estructura de la frase estorban al lector tanto como el vocabulario.

Si enseñas, investigas la adquisición de segundas lenguas o simplemente lees mucho en una lengua que no es la tuya, nos gustaría saber qué ves.

## Hoja de ruta (TODO)

Planeado pero aún no hecho, más o menos por prioridad.

- [ ] **Texto dentro de imágenes.** Capturas, gráficos, carteles y memes: reconocer el texto en local, glosar las palabras según tu nivel, ofrecer traducción completa y volver a la imagen original.
- [ ] **Artículos científicos.** Soporte específico para arXiv (HTML y PDF): tarjetas por sección, términos explicados la primera vez, y figuras, ecuaciones y citas enlazadas a su lugar.
- [ ] **Artículos e hilos de X (Twitter).** Leer un hilo entero como un solo texto: resumen, puntos clave y glosas a tu nivel.
- [ ] **Artículos y respuestas de Zhihu.** Tarjetas de lectura en páginas chinas; en una pregunta, cada respuesta resumida y comparada lado a lado.
- [ ] **Comprensión por sitio.** Un adaptador ligero por sitio que sabe dónde está el texto y cómo se estructura, para ajustar comprensión, traducción y tarjetas. Más sitios según lo pidan los lectores.

Cuéntanos en un issue cuál quieres primero.

## Limitaciones, con franqueza

- La interfaz está solo en chino, y la tabla de dificultad está hecha para aprendices sinohablantes entre los niveles CET-4 y CET-6, aproximadamente.
- Sin modelo, las glosas son acepciones de diccionario fuera de contexto; las palabras polisémicas pueden no acertar.
- Las respuestas del modelo y las fichas de página son texto generado y pueden contener errores. La interfaz indica siempre de dónde procede un significado.
- La usa a diario un número muy pequeño de personas. Habrá asperezas; por favor, comunícalas.
- No admite PDF escaneados ni vídeos sin subtítulos.

## Desarrollo

```sh
npm test                 # todas las pruebas sin conexión: modelo simulado, Chromium aislado, sin red, sin clave
npm run lint
npm run package          # genera dist/fishtrap-x.y.z.zip
```

[CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md) (en chino).

## Licencia

Código: [MIT](LICENSE). El diccionario incluido (ECDICT, MIT) y los datos derivados a nivel de palabra (CC BY-SA 4.0; CEFR-J bajo sus propios términos) conservan los términos de sus fuentes; créditos y detalles en [DATA-SOURCES.md](DATA-SOURCES.md).

## Referencias

1. Nagy, W. E., Herman, P. A., & Anderson, R. C. (1985). Learning words from context. *Reading Research Quarterly, 20*(2), 233–253.
2. Webb, S., Uchihara, T., & Yanagisawa, A. (2023). How effective is second language incidental vocabulary learning? A meta-analysis. *Language Teaching, 56*(2), 161–180.
3. Krashen, S. (1989). We acquire vocabulary and spelling by reading: Additional evidence for the input hypothesis. *The Modern Language Journal, 73*(4), 440–464.
4. Hu, M., & Nation, I. S. P. (2000). Unknown vocabulary density and reading comprehension. *Reading in a Foreign Language, 13*(1), 403–430.
5. Schmitt, N., Jiang, X., & Grabe, W. (2011). The percentage of words known in a text and reading comprehension. *The Modern Language Journal, 95*(1), 26–43.
6. Yanagisawa, A., Webb, S., & Uchihara, T. (2020). How do different forms of glossing contribute to L2 vocabulary learning from reading? A meta-regression analysis. *Studies in Second Language Acquisition, 42*(2), 411–438.
7. Hulstijn, J. H., Hollander, M., & Greidanus, T. (1996). Incidental vocabulary learning by advanced foreign language students: The influence of marginal glosses, dictionary use, and reoccurrence of unknown words. *The Modern Language Journal, 80*(3), 327–339.
8. Uchihara, T., Webb, S., & Yanagisawa, A. (2019). The effects of repetition on incidental vocabulary learning: A meta-analysis of correlational studies. *Language Learning, 69*(3), 559–599.
9. Mestres-Missé, A., Rodriguez-Fornells, A., & Münte, T. F. (2007). Watching the brain during meaning acquisition. *Cerebral Cortex, 17*(8), 1858–1866.
10. Kutas, M., & Hillyard, S. A. (1980). Reading senseless sentences: Brain potentials reflect semantic incongruity. *Science, 207*(4427), 203–205.
11. Davis, M. H., & Gaskell, M. G. (2009). A complementary systems account of word learning: Neural and behavioural evidence. *Philosophical Transactions of the Royal Society B, 364*(1536), 3773–3800.
12. Dumay, N., & Gaskell, M. G. (2007). Sleep-associated changes in the mental representation of spoken words. *Psychological Science, 18*(1), 35–39.
13. Kalyuga, S., Ayres, P., Chandler, P., & Sweller, J. (2003). The expertise reversal effect. *Educational Psychologist, 38*(1), 23–31.
14. Wood, D., Bruner, J. S., & Ross, G. (1976). The role of tutoring in problem solving. *Journal of Child Psychology and Psychiatry, 17*(2), 89–100.
15. Rasch, G. (1960). *Probabilistic models for some intelligence and attainment tests.* Danish Institute for Educational Research.
16. Lemhöfer, K., & Broersma, M. (2012). Introducing LexTALE: A quick and valid Lexical Test for Advanced Learners of English. *Behavior Research Methods, 44*(2), 325–343.
17. Risko, E. F., & Gilbert, S. J. (2016). Cognitive offloading. *Trends in Cognitive Sciences, 20*(9), 676–688.
18. Kosmyna, N., et al. (2025). Your brain on ChatGPT: Accumulation of cognitive debt when using an AI assistant for essay writing task. *arXiv:2506.08872* (preprint).
19. Adler, M. J., & Van Doren, C. (1972). *How to read a book* (rev. ed.). Simon & Schuster.
