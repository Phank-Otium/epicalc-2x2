# EpiCalc 2x2

**Calculadora epidemiológica para tablas de contingencia 2×2 en el panel lateral de Chrome.**  
**Epidemiological calculator for 2×2 contingency tables in the Chrome side panel.**

---

## Español

**EpiCalc 2x2** es una extensión de navegador (Manifest V3) diseñada para calcular medidas de asociación y pruebas de significancia estadística en tablas de 2×2 sin salir de tu planilla de Google Sheets ni de tu flujo de trabajo. Todo el procesamiento se realiza de forma local en el navegador, sin enviar datos a servidores externos.

### Métricas que calcula
* **Riesgo Relativo (RR)** con Intervalo de Confianza al 95% (IC 95%).
* **Odds Ratio (OR)** con Intervalo de Confianza al 95% (IC 95%).
* **Prueba Chi-cuadrado de Pearson** (1 gl) y su p-valor.
* **Prueba Chi-cuadrado con corrección de continuidad de Yates** y su p-valor.
* **Test Exacto de Fisher** (p-valor bilateral) mediante cálculo hipergeométrico exacto con log-factoriales.

### Modos de entrada
1. **Tabla resumen (a, b, c, d):** Ingreso manual directo de las frecuencias observadas según exposición y evento.
2. **Microdatos crudos (CSV / Google Sheets):** Carga de archivos `.csv`, `.tsv` o `.txt`, o pegado directo (`Ctrl+C` / `Ctrl+V`) desde Google Sheets. Detecta automáticamente delimitadores (tabulación, punto y coma, coma) y agrupa los registros según las columnas y categorías seleccionadas.

### Validaciones incluidas
* Despliegue de las **frecuencias esperadas bajo H₀** (`Ea`, `Eb`, `Ec`, `Ed`), resaltando valores menores a 5.
* Alerta automática cuando alguna frecuencia esperada es `< 5`, recomendando priorizar el Test Exacto de Fisher.
* **Corrección de Haldane-Anscombe** (`+0.5` por celda) cuando existe alguna celda con valor cero.
* Copiado rápido del resumen formateado al portapapeles.
* **Soporte bilingüe automático (es / en)** según el idioma configurado en el navegador (`chrome.i18n`).

### Estructura del proyecto
```text
├── _locales/
│   ├── en/messages.json   # Textos en inglés (idioma por defecto)
│   └── es/messages.json   # Textos en español
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── manifest.json          # Configuración Manifest V3
├── background.js          # Service worker para abrir el panel lateral
├── sidepanel.html         # Interfaz del panel lateral
├── stats.js               # Motor estadístico (RR, OR, Chi², Yates, Fisher)
└── app.js                 # Lógica de UI, parser CSV/TSV y traducciones
