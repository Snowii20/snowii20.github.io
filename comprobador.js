(function () {
  var data = window.ZBE_DATA || [];
  var form = document.getElementById('comprobador-form');
  if (!form) return;
  var selCiudad = document.getElementById('ciudad');
  var selEtq = document.getElementById('etiqueta');
  var out = document.getElementById('resultado');
  var titulos = {
    si: 'Sí, puedes entrar',
    limitado: 'Puedes entrar, pero con limitaciones',
    no: 'No, tienes el acceso restringido',
    duda: 'Situación incierta: compruébalo antes de ir'
  };
  var nombreEtq = { sin: 'sin etiqueta', B: 'etiqueta B', C: 'etiqueta C', ECO: 'etiqueta ECO', CERO: 'etiqueta CERO' };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var c = data.find(function (x) { return x.slug === selCiudad.value; });
    var k = selEtq.value;
    if (!c || !k) return;
    var r = c.etiquetas[k];
    out.className = 'resultado show r-' + r.v;
    out.innerHTML =
      '<h3>' + titulos[r.v] + '</h3>' +
      '<p><strong>' + esc(c.nombre) + ', ' + nombreEtq[k] + ':</strong> ' + esc(r.nota) + '</p>' +
      '<p><strong>Horario:</strong> ' + esc(c.horario) + '</p>' +
      '<p><strong>Multa:</strong> ' + esc(c.multa) + '</p>' +
      '<p><a href="/ciudades/' + c.slug + '/">Ver la ficha completa de ' + esc(c.nombre) + ' →</a></p>';
    if (window.gtag) window.gtag('event', 'comprobar_zbe', { ciudad: c.slug, etiqueta: k, resultado: r.v });
  });
})();
