/* El Semáforo Chapín — map.js
 * Renderiza los 340 municipios reales con D3 + SVG (un <path> por municipio,
 * id = "m-<codigo_mun>"). No simplifica ni deforma la geometría: se dibujan
 * todos los vértices del GeoJSON con una proyección Mercator ajustada al lienzo.
 */
(function (global) {
  'use strict';

  const W = 1000, H = 1000; // viewBox (el SVG escala sin pérdida; nítido en 4K)

  // D3 usa geometría esférica: los anillos exteriores deben ir en sentido horario.
  // Si un polígono tiene el sentido contrario (RFC 7946), su área cubre casi
  // todo el globo; en ese caso invertimos sus anillos (no cambia ningún vértice).
  function rewind(feature) {
    const g = feature.geometry;
    const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    polys.forEach((poly) => {
      const area = d3.geoArea({ type: 'Polygon', coordinates: poly });
      if (area > 2 * Math.PI) poly.forEach((ring) => ring.reverse());
    });
    return feature;
  }

  const SCMap = {
    svg: null,
    paths: null,          // selección D3
    byId: new Map(),      // codigo_mun (string) -> elemento <path>
    features: [],
    projection: null,
    current: null,        // string de estados actual (orden de "order")
    order: [],            // elementos en el orden de timeline.ids

    init(svgEl, geojson) {
      this.features = geojson.features.map(rewind);
      this.svg = d3.select(svgEl)
        .attr('viewBox', `0 0 ${W} ${H}`)
        .attr('preserveAspectRatio', 'xMidYMid meet');

      // Mercator (conforme): conserva formas y proporciones de los municipios.
      this.projection = d3.geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], geojson);
      const path = d3.geoPath(this.projection);

      // Ajustar el viewBox a la extensión real para no dejar márgenes muertos.
      const [[x0, y0], [x1, y1]] = path.bounds(geojson);
      const pad = 8;
      this.svg.attr('viewBox', `${(x0 - pad).toFixed(2)} ${(y0 - pad).toFixed(2)} ${(x1 - x0 + 2 * pad).toFixed(2)} ${(y1 - y0 + 2 * pad).toFixed(2)}`);

      const g = this.svg.append('g').attr('class', 'munis');
      this.paths = g.selectAll('path')
        .data(this.features)
        .join('path')
        .attr('class', 'm')
        .attr('id', (d) => 'm-' + d.properties.codigo_mun)
        .attr('data-codigo', (d) => d.properties.codigo_mun)
        .attr('data-municipio', (d) => d.properties.municipio)
        .attr('data-departamento', (d) => d.properties.departamento)
        .attr('data-cod-dep', (d) => d.properties.cod_dep)
        .attr('d', path);

      this.paths.each((d, i, nodes) => this.byId.set(String(d.properties.codigo_mun), nodes[i]));
      return this;
    },

    /** Define el orden de municipios usado por la cronología. */
    setOrder(ids) {
      this.order = ids.map((id) => this.byId.get(String(id)) || null);
      const missing = ids.filter((id) => !this.byId.has(String(id)));
      if (missing.length) console.warn('Municipios de la cronología sin polígono:', missing);
    },

    /** Aplica un estado: string con un carácter por municipio ('v','a','r'). */
    apply(state) {
      if (state === this.current) return;
      const prev = this.current;
      for (let i = 0; i < this.order.length; i++) {
        const c = state.charCodeAt(i);
        if (prev && prev.charCodeAt(i) === c) continue;
        const el = this.order[i];
        if (el) el.setAttribute('class', 'm ' + state[i]);
      }
      // conservar el resaltado del tooltip
      if (this.hovered) this.hovered.classList.add('hover');
      this.current = state;
    },

    count(state) {
      let v = 0, a = 0, r = 0;
      for (let i = 0; i < state.length; i++) {
        const c = state[i];
        if (c === 'v') v++; else if (c === 'a') a++; else if (c === 'r') r++;
      }
      return { v, a, r };
    },

    colorOf(el) {
      if (el.classList.contains('v')) return 'v';
      if (el.classList.contains('a')) return 'a';
      if (el.classList.contains('r')) return 'r';
      return null;
    },

    /**
     * Exporta el mapa como PNG en alta resolución.
     * Se serializa el SVG con los colores resueltos (no depende del CSS).
     */
    async exportPNG({ width = 3840, title = '', subtitle = '', footer = '', dark = true } = {}) {
      const svgEl = this.svg.node();
      const vb = svgEl.viewBox.baseVal;
      const css = getComputedStyle(document.documentElement);
      const col = {
        v: css.getPropertyValue('--c-v').trim(),
        a: css.getPropertyValue('--c-a').trim(),
        r: css.getPropertyValue('--c-r').trim(),
        off: css.getPropertyValue('--c-off').trim(),
      };
      const bg = dark ? '#0f1115' : '#f6f4ef';
      const fg = dark ? '#eef0f4' : '#16181d';
      const muted = dark ? '#9aa1ae' : '#646a75';
      const stroke = dark ? 'rgba(10,12,16,0.6)' : 'rgba(30,30,30,0.5)';

      const headH = vb.height * 0.13, footH = vb.height * 0.07;
      const totalH = vb.height + headH + footH;
      const ns = 'http://www.w3.org/2000/svg';
      const out = document.createElementNS(ns, 'svg');
      out.setAttribute('xmlns', ns);
      out.setAttribute('viewBox', `${vb.x} ${vb.y - headH} ${vb.width} ${totalH}`);
      const h = Math.round(width * totalH / vb.width);
      out.setAttribute('width', width);
      out.setAttribute('height', h);
      const rect = document.createElementNS(ns, 'rect');
      Object.entries({ x: vb.x, y: vb.y - headH, width: vb.width, height: totalH, fill: bg })
        .forEach(([k, v]) => rect.setAttribute(k, v));
      out.appendChild(rect);
      const sw = (vb.width / width) * 2.2; // ~2 px de borde en la imagen final
      const g = document.createElementNS(ns, 'g');
      g.setAttribute('stroke', stroke);
      g.setAttribute('stroke-width', sw);
      g.setAttribute('stroke-linejoin', 'round');
      this.paths.each(function () {
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', this.getAttribute('d'));
        const c = SCMap.colorOf(this);
        p.setAttribute('fill', c ? col[c] : col.off);
        g.appendChild(p);
      });
      out.appendChild(g);
      const text = (str, y, size, color, weight) => {
        const t = document.createElementNS(ns, 'text');
        t.setAttribute('x', vb.x + vb.width * 0.03);
        t.setAttribute('y', y);
        t.setAttribute('font-family', 'system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif');
        t.setAttribute('font-size', size);
        t.setAttribute('font-weight', weight || 400);
        t.setAttribute('fill', color);
        t.textContent = str;
        out.appendChild(t);
      };
      text(title, vb.y - headH * 0.5, headH * 0.34, fg, 800);
      text(subtitle, vb.y - headH * 0.16, headH * 0.17, muted);
      text(footer, vb.y + vb.height + footH * 0.6, footH * 0.26, muted);

      const xml = new XMLSerializer().serializeToString(out);
      const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
      try {
        const img = new Image();
        img.decoding = 'async';
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, width, h);
        return await new Promise((res) => canvas.toBlob(res, 'image/png'));
      } finally {
        URL.revokeObjectURL(url);
      }
    },
  };

  global.SCMap = SCMap;
})(window);
