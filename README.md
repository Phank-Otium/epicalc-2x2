# EpiCalc 2x2

**Calculadora epidemiológica para tablas de contingencia 2×2 en el panel lateral de Chrome.**  
**Epidemiological calculator for 2×2 contingency tables in the Chrome side panel.**

[Español](#español) | [English](#english)

---

## Español

**EpiCalc 2x2** es una extensión de navegador (Manifest V3) diseñada para calcular medidas de asociación y pruebas de significancia estadística en tablas de 2×2 sin salir de tu planilla de Google Sheets ni de tu flujo de trabajo. Todo el procesamiento se realiza de forma local en el navegador, sin enviar datos a servidores externos.

### Métricas que calcula
- **Riesgo Relativo (RR)** con Intervalo de Confianza al 95% (IC 95%).
- **Odds Ratio (OR)** con Intervalo de Confianza al 95% (IC 95%).
- **Prueba Chi-cuadrado de Pearson** (1 gl) y su p-valor.
- **Prueba Chi-cuadrado con corrección de continuidad de Yates** y su p-valor.
- **Test Exacto de Fisher** (p-valor bilateral) mediante cálculo hipergeométrico exacto con log-factoriales.

### Modos de entrada
1. **Tabla resumen (a, b, c, d):** Ingreso manual directo de las frecuencias observadas según exposición y evento.
2. **Microdatos crudos (CSV / Google Sheets):** Carga de archivos `.csv`, `.tsv` o `.txt`, o pegado directo (`Ctrl+C` / `Ctrl+V`) desde Google Sheets. Detecta automáticamente delimitadores (tabulación, punto y coma, coma) y agrupa los registros según las columnas y categorías seleccionadas.

### Validaciones incluidas
- Despliegue de las **frecuencias esperadas bajo H₀** (`Ea`, `Eb`, `Ec`, `Ed`), resaltando valores menores a 5.
- Alerta automática cuando alguna frecuencia esperada es `< 5`, recomendando priorizar el Test Exacto de Fisher.
- **Corrección de Haldane-Anscombe** (`+0.5` por celda) cuando existe alguna celda con valor cero.
- Copiado rápido del resumen formateado al portapapeles.
- **Soporte bilingüe automático (es / en)** según el idioma configurado en el navegador (`chrome.i18n`).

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
```

### Instalación en modo desarrollador
1. Descarga o clona este repositorio.
2. Abre `chrome://extensions/` en Chrome, Edge o Brave.
3. Activa el **Modo de desarrollador** en la esquina superior derecha.
4. Haz clic en **Cargar descomprimida** y selecciona la carpeta del proyecto.

### Empaquetado para Chrome Web Store
```bash
zip -r ../epicalc-v1.2.0.zip manifest.json background.js sidepanel.html stats.js app.js icons _locales -x "*.DS_Store"
```

### Privacidad
Todos los cálculos se ejecutan localmente en la memoria del navegador. No recopila, almacena ni transmite datos personales, clínicos o archivos cargados.

---

## English

**EpiCalc 2x2** is a Chrome extension (Manifest V3) built to compute epidemiological association measures and statistical significance tests for 2×2 contingency tables directly in the browser side panel, without leaving your Google Sheets workflow. All calculations run locally in the browser without sending any data to external servers.

### Metrics Calculated
- **Relative Risk (RR)** with 95% Confidence Interval (95% CI).
- **Odds Ratio (OR)** with 95% Confidence Interval (95% CI).
- **Pearson Chi-Square Test** (1 df) and p-value.
- **Yates' Continuity-Corrected Chi-Square Test** and p-value.
- **Fisher's Exact Test** (two-sided p-value) using log-factorial hypergeometric probabilities.

### Input Modes
1. **Summary table (a, b, c, d):** Direct manual entry of observed counts by exposure and outcome.
2. **Raw microdata (CSV / Google Sheets):** Upload `.csv`, `.tsv`, or `.txt` files, or paste cells directly (`Ctrl+C` / `Ctrl+V`) from Google Sheets. Automatically detects delimiters (tab, semicolon, comma) and aggregates records based on selected columns and categories.

### Built-in Validations
- Displays **expected frequencies under H₀** (`Ea`, `Eb`, `Ec`, `Ed`), highlighting values below 5.
- Automatic warning when any expected frequency is `< 5`, recommending Fisher's Exact Test.
- **Haldane-Anscombe correction** (`+0.5` per cell) when any cell equals zero.
- One-click formatted summary copy to clipboard.
- **Automatic bilingual UI (en / es)** matching the browser locale (`chrome.i18n`).

### Project Structure
```text
├── _locales/
│   ├── en/messages.json   # English strings (default locale)
│   └── es/messages.json   # Spanish strings
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── manifest.json          # Manifest V3 configuration
├── background.js          # Service worker to open the side panel
├── sidepanel.html         # Side panel user interface
├── stats.js               # Statistical engine (RR, OR, Chi², Yates, Fisher)
└── app.js                 # UI logic, CSV/TSV parser, and i18n helper
```

### Developer Installation
1. Clone or download this repository.
2. Open `chrome://extensions/` in Chrome, Edge, or Brave.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the project folder.

### Packaging for the Chrome Web Store
```bash
zip -r ../epicalc-v1.2.0.zip manifest.json background.js sidepanel.html stats.js app.js icons _locales -x "*.DS_Store"
```

### Privacy
All processing happens locally in browser memory. No personal, clinical, or uploaded file data is collected, stored, or transmitted.

---

**Author / Autor:** Federico Daniel Martinez
