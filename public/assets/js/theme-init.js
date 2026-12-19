// Appliqué dans <head> avant l'affichage : évite le flash clair → sombre
(function () { try { var t = localStorage.getItem('m30-theme'); if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); } catch (e) {} })();
