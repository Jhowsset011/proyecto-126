// «Fuentes y método»: de dónde sale cada dato del Radar, cómo leerlo, qué cuesta y sus límites.
import {AlertTriangle, BookOpen, Coins, Database, Lock, Ruler, TrendingUp} from 'lucide-react';
import {CACHE_DAYS, MAX_COMPARE, MAX_KEYWORDS} from '../lib/demand';
import {fmt} from './DemandCharts';

const TERMS: [string, string][] = [
  ['Búsquedas / mes', 'Media mensual de búsquedas en Google desde República Dominicana en los últimos 12 meses, según Google Ads. Son búsquedas, no personas ni ventas.'],
  ['Último mes y 12 meses', 'El historial mensual de cada palabra. El mes más reciente suele ser el mes anterior: Google publica los datos con algunas semanas de retraso.'],
  ['Tendencia', 'Media de los últimos 3 meses frente a los 3 anteriores. «Subiendo» si crece un 15 % o más; «bajando» si cae un 15 % o más.'],
  ['Nivel de demanda', 'Alta: 1,000 búsquedas al mes o más. Media: de 100 a 999. Baja: menos de 100.'],
  ['Mejor mes', 'El mes con más búsquedas del último año. Ayuda a planificar el inventario por temporada.'],
  ['Coste por clic (CPC)', 'Lo que pagan los anunciantes en Google Ads por cada clic, en USD. Un valor alto suele indicar intención de compra y más competencia.'],
  ['Intención', 'Se deduce de las palabras: «comprar», «dónde comprar» → compra; «precio», «oferta» → precio; el resto, exploración. No es una probabilidad de compra.'],
  ['Por días (estimado)', 'Google Trends da la forma de cada día del mes (0–100) y Google Ads el total del mes; las búsquedas de cada día se reparten según esa forma. Son aproximadas. Los productos con muy pocas búsquedas no tienen datos diarios.'],
  ['Quincena', 'Días 14–16 y fin de mes (cuando se cobra en RD). Se compara su media con la del resto del mes.'],
  ['Calendario de pronóstico', 'Especulación de qué días serán fuertes en un mes próximo: aprende el efecto del día de la semana, de la quincena y de las fechas comerciales de RD con los últimos 6 meses por día y el mismo mes del año pasado. Los picos únicos se excluyen. La «prueba de acierto» lo aplica a un mes ya pasado.'],
  ['Índice 100', 'En las comparaciones, cada producto empieza en 100 en su primer mes con datos. Sirve para comparar si suben o bajan productos de tamaños muy distintos.'],
];

export function MethodView() {
  return <div className="method">
    <section className="panel">
      <div className="panel-header"><div><span className="section-eyebrow">FUENTE DE DATOS</span><h2>Qué está conectado</h2></div><span className="badge mint">Conectado</span></div>
      <div className="source-grid">
        <article className="source-card"><Database size={22} className="mint-text" /><h3>DataForSEO · Google Ads</h3><span className="section-eyebrow">FUENTE PRINCIPAL</span>
          <p>Los volúmenes salen del Planificador de palabras clave de Google Ads, consultado a través de DataForSEO con la ubicación <strong>República Dominicana</strong> (todos los idiomas). Es la misma fuente que usan las agencias de publicidad.</p></article>
        <article className="source-card"><TrendingUp size={22} className="mint-text" /><h3>Qué puedes consultar</h3><span className="section-eyebrow">TRES FORMAS</span>
          <p><strong>Un producto:</strong> informe completo con 12 meses, temporada, CPC y variantes. <strong>Comparar:</strong> hasta {MAX_COMPARE} productos en la misma gráfica. <strong>Lista:</strong> hasta {fmt(MAX_KEYWORDS)} palabras en una sola consulta. <strong>Demanda por días:</strong> hasta 5 productos, cada día de un mes. <strong>Calendario de pronóstico:</strong> qué días de un mes próximo serán más fuertes.</p></article>
      </div>
    </section>

    <div className="method-grid">
      <section className="panel method-card">
        <Ruler size={22} className="mint-text" /><h2>Cómo leer cada número</h2>
        <dl className="method-terms">{TERMS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
      </section>
      <div className="dm-stack">
        <section className="panel method-card">
          <Coins size={22} className="amber-text" /><h2>Cuánto cuesta</h2>
          <p><strong>DataForSEO cobra por consulta, no por palabra:</strong> unos 0.09 USD, sea 1 palabra o {fmt(MAX_KEYWORDS)}. Por eso conviene analizar listas.</p>
          <p><strong>Caché de {CACHE_DAYS} días:</strong> cada palabra consultada se guarda. Si vuelves a buscarla dentro de ese plazo, sale gratis, y lo mismo al abrir el historial, «Ver informe» o «Comparar» con datos ya cargados.</p>
          <p><strong>Por días y pronóstico (Google Trends):</strong> cada producto y cada bloque de 3 meses es 1 consulta de ~0.011 USD, y se guarda por separado: lo ya buscado sale gratis en cualquier combinación. Los meses cerrados se guardan un año; los que incluyen días recientes, un día. Un pronóstico nuevo usa unas 3 consultas por producto.</p>
          <p><strong>Límite diario:</strong> el servidor deja de consultar al llegar al tope configurado en Cloudflare (1 USD al día por defecto). Las listas muestran cuánto costó cada consulta y cuánto llevas gastado hoy.</p>
        </section>
        <section className="panel method-card">
          <Lock size={22} className="mint-text" /><h2>Privacidad</h2>
          <p>Todo el Radar está detrás de tu usuario y contraseña. Las búsquedas y el historial se guardan en tu base de datos de Cloudflare; las claves de DataForSEO solo existen como secretos en Cloudflare y nunca llegan al navegador.</p>
        </section>
      </div>
    </div>

    <section className="panel method-card method-limits">
      <AlertTriangle size={22} className="amber-text" /><h2>Límites que conviene conocer</h2>
      <ul>
        <li><strong>Google redondea los volúmenes</strong> en tramos (10, 20, 30… 1,000, 1,300…). Úsalos para comparar, no como cifras exactas.</li>
        <li><strong>Las variantes casi idénticas comparten el mismo dato</strong> («pc gamer» y «pc gaming», o una palabra mal escrita). No se deben sumar como si fueran mercados distintos.</li>
        <li><strong>«Sin datos» no significa cero:</strong> Google no publica volumen para búsquedas muy poco frecuentes.</li>
        <li><strong>Búsquedas no son ventas.</strong> Miden interés en Google; combínalas con tu margen, tu inventario y lo que ves en tienda.</li>
      </ul>
      <p className="helper"><BookOpen size={14} /> Fuentes: DataForSEO · Google Ads Search Volume y Google Trends Explore (ubicación 2214, República Dominicana).</p>
    </section>
  </div>;
}
