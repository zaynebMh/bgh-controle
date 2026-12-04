/*!
 * BGH — Contrôle de fiabilité d'un résultat affiché
 * Défi BGH, Nuit de l'Info 2026 (hub de Castres)
 *
 * Module autonome, sans dépendance, licence libre (MIT).
 * Depuis un résultat affiché, l'utilisateur peut :
 *   1. consulter les données sources et la règle de calcul ;
 *   2. rejouer un cas d'anomalie (doublon, donnée manquante, incohérente)
 *      et comparer le résultat initial au résultat estimé après correction ;
 *   3. accepter la correction ou laisser l'anomalie à vérifier, avec un motif.
 *      Chaque décision est conservée dans un journal en ajout seul.
 *
 * Utilisation : var ctrl = BGHControle.attacher('#mon-resultat', config);
 * Voir INTEGRATION.md pour la description de la configuration.
 */
(function (global) {
  'use strict';

  var TYPES = {
    doublon:     { libelle: 'Donnée en double',   court: 'Doublon' },
    manquante:   { libelle: 'Donnée manquante',   court: 'Manquante' },
    incoherente: { libelle: 'Donnée incohérente', court: 'Incohérente' }
  };

  var DECISIONS = {
    acceptee:   'Correction acceptée',
    a_verifier: 'Laissée à vérifier'
  };

  /* ---------- utilitaires ---------- */

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Empreinte FNV-1a 32 bits : identifie la version exacte des données sur laquelle porte une décision.
  function empreinte(obj) {
    var s = JSON.stringify(obj), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }

  function signe(n) {
    if (n > 0) return '+' + n;
    if (n < 0) return '−' + Math.abs(n);
    return '0';
  }

  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString('fr-FR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    } catch (e) { return iso; }
  }

  function pluriel(n, mot) { return n + ' ' + mot + (Math.abs(n) > 1 ? 's' : ''); }

  function stockage(cle) {
    var memoire = [];
    return {
      lire: function () {
        try {
          var v = global.localStorage && global.localStorage.getItem(cle);
          if (v) return JSON.parse(v);
        } catch (e) { /* stockage indisponible : on garde la mémoire */ }
        return memoire.slice();
      },
      ecrire: function (j) {
        memoire = j.slice();
        try { global.localStorage && global.localStorage.setItem(cle, JSON.stringify(j)); } catch (e) { /* idem */ }
      }
    };
  }

  function telecharger(nom, contenu, type) {
    var blob = new Blob([contenu], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------- module ---------- */

  function attacher(cible, cfg) {
    if (typeof cible === 'string') cible = document.querySelector(cible);
    if (!cible) throw new Error('BGHControle : élément cible introuvable');

    var unite = cfg.unite || '';
    var cleLigne = cfg.cleLigne || function (r) { return r.id; };
    var store = stockage('bgh-controle:' + cfg.id);
    var journal = store.lire();
    var etat = { onglet: 'preuve', scenario: 'reel', formOuvert: {}, erreur: {} };

    function uniteDe(n) {
      if (!unite) return '';
      return Math.abs(n) > 1 && cfg.unitePluriel !== false ? (cfg.unitePluriel || unite) : (cfg.uniteSingulier || unite);
    }

    function lignesScenario(id) {
      var base = cfg.lignes().map(function (r) { return Object.assign({}, r); });
      if (id === 'reel') return base;
      var sc = (cfg.scenarios || []).filter(function (s) { return s.id === id; })[0];
      return sc ? sc.lignes(base) : base;
    }

    function libelleScenario(id) {
      if (id === 'reel') return cfg.libelleReel || 'Données actuelles';
      var sc = (cfg.scenarios || []).filter(function (s) { return s.id === id; })[0];
      return sc ? sc.libelle : id;
    }

    function modeDe(id) { return id === 'reel' ? 'reel' : 'simulation:' + id; }

    // Calcule le résultat, détecte les anomalies et mesure l'effet de chaque correction.
    function analyser(rows) {
      var initial = cfg.calculer(rows);
      var anomalies = [];
      (cfg.controles || []).forEach(function (ctrl) {
        (ctrl.detecter(rows) || []).forEach(function (a) {
          var apres = cfg.calculer(a.corriger(rows));
          anomalies.push({
            cle: ctrl.id + ':' + a.lignes.slice().sort().join('+'),
            controle: ctrl.id,
            type: ctrl.type,
            regle: ctrl.libelle,
            lignes: a.lignes,
            explication: a.explication,
            correction: a.correction,
            estimation: !!a.estimation,
            corriger: a.corriger,
            avant: initial.valeur,
            apresSeule: apres.valeur,
            effet: apres.valeur - initial.valeur
          });
        });
      });
      var toutCorrige = anomalies.reduce(function (r, x) { return x.corriger(r); }, rows);
      return {
        rows: rows,
        initial: initial,
        anomalies: anomalies,
        corrige: cfg.calculer(toutCorrige),
        estimation: anomalies.some(function (x) { return x.estimation; }),
        empreinte: empreinte(rows)
      };
    }

    function derniereDecision(mode, cleA) {
      for (var i = journal.length - 1; i >= 0; i--) {
        if (journal[i].mode === mode && journal[i].anomalie === cleA) return journal[i];
      }
      return null;
    }

    // Valeur officielle : valeur calculée + corrections acceptées sur les données réelles.
    function officiel() {
      var a = analyser(lignesScenario('reel'));
      var acceptees = [], aVerifier = [], sansDecision = [];
      a.anomalies.forEach(function (x) {
        var d = derniereDecision('reel', x.cle);
        if (!d) sansDecision.push(x);
        else if (d.decision === 'acceptee') acceptees.push(x);
        else aVerifier.push({ anomalie: x, decision: d });
      });
      var rows = acceptees.reduce(function (r, x) { return x.corriger(r); }, a.rows);
      var calc = acceptees.length ? cfg.calculer(rows) : a.initial;
      return { analyse: a, valeur: calc.valeur, calcul: calc, acceptees: acceptees, aVerifier: aVerifier, sansDecision: sansDecision };
    }

    /* ---------- widget affiché dans l'application ---------- */

    function rendreWidget() {
      var o = officiel(), a = o.analyse;
      var etatW, badge;
      if (!a.anomalies.length) {
        etatW = 'ok';
        badge = '✓ Contrôlé : aucune anomalie détectée';
      } else if (o.sansDecision.length) {
        etatW = 'alerte';
        badge = '⚠ ' + pluriel(o.sansDecision.length, 'anomalie') + ' détectée' + (o.sansDecision.length > 1 ? 's' : '') +
          ' · valeur probable : ' + a.corrige.valeur;
      } else if (o.aVerifier.length) {
        etatW = 'alerte';
        badge = '⚠ À vérifier · valeur probable : ' + a.corrige.valeur +
          ' · motif : « ' + esc(o.aVerifier[o.aVerifier.length - 1].decision.motif) + ' »';
      } else {
        etatW = 'corrige';
        badge = '✓ Corrigé (' + a.initial.valeur + ' → ' + o.valeur + ') · voir le journal';
      }

      cible.innerHTML =
        '<div class="bghc-resultat" data-etat="' + etatW + '">' +
          '<div class="bghc-libelle">' + esc(cfg.titre) + '</div>' +
          '<div class="bghc-valeur"><span class="bghc-nombre" data-test="valeur">' + esc(o.valeur) + '</span>' +
          ' <span class="bghc-unite">' + esc(uniteDe(o.valeur)) + '</span></div>' +
          (o.acceptees.length ? '<div class="bghc-brut">Valeur brute calculée : ' + esc(a.initial.valeur) + '</div>' : '') +
          '<div class="bghc-badge" data-test="badge">' + badge + '</div>' +
          '<button type="button" class="bghc-btn bghc-verifier">Vérifier ce chiffre</button>' +
        '</div>';
      cible.querySelector('.bghc-verifier').addEventListener('click', ouvrir);
    }

    /* ---------- fenêtre de contrôle ---------- */

    var dlg = document.createElement('dialog');
    dlg.className = 'bghc-dialog';
    dlg.setAttribute('aria-label', 'Contrôle du résultat : ' + cfg.titre);
    document.body.appendChild(dlg);

    function ouvrir() {
      etat.onglet = 'preuve';
      rendreDialog();
      if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); }
      else dlg.setAttribute('open', '');
    }

    function fermer() {
      if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
    }

    function rendreDialog() {
      var onglets = [
        ['preuve', '1 · D\'où vient ce chiffre'],
        ['rejeu', '2 · Anomalies et correction'],
        ['journal', '3 · Journal des décisions']
      ];
      var corps = etat.onglet === 'preuve' ? vuePreuve() : etat.onglet === 'rejeu' ? vueRejeu() : vueJournal();
      dlg.innerHTML =
        '<div class="bghc-entete">' +
          '<div><div class="bghc-surtitre">Peut-on se fier à ce chiffre ?</div>' +
          '<h2>' + esc(cfg.titre) + (cfg.contexte ? ' <span class="bghc-contexte">· ' + esc(cfg.contexte) + '</span>' : '') + '</h2></div>' +
          '<button type="button" class="bghc-fermer" data-action="fermer" aria-label="Fermer">×</button>' +
        '</div>' +
        '<nav class="bghc-onglets" role="tablist">' +
          onglets.map(function (o) {
            return '<button type="button" role="tab" aria-selected="' + (etat.onglet === o[0]) + '" data-action="onglet" data-onglet="' + o[0] + '">' + o[1] +
              (o[0] === 'journal' && journal.length ? ' <span class="bghc-pastille">' + journal.length + '</span>' : '') + '</button>';
          }).join('') +
        '</nav>' +
        '<div class="bghc-corps">' + corps + '</div>';
    }

    function tableLignes(rows, analyse, calcul, seulement) {
      var cols = cfg.colonnes;
      var parLigne = {};
      analyse.anomalies.forEach(function (x) {
        x.lignes.forEach(function (id) { (parLigne[id] = parLigne[id] || []).push(x); });
      });
      var liste = seulement ? rows.filter(function (r) { return seulement.indexOf(cleLigne(r)) >= 0; }) : rows;
      return '<div class="bghc-table-wrap"><table class="bghc-table"><thead><tr>' +
        cols.map(function (c) { return '<th>' + esc(c.libelle) + '</th>'; }).join('') +
        '<th>Compté ?</th><th>Contrôle</th></tr></thead><tbody>' +
        liste.map(function (r) {
          var id = cleLigne(r);
          var c = calcul.compte[id] || { compte: false, raison: '' };
          var anos = parLigne[id] || [];
          return '<tr class="' + (anos.length ? 'bghc-ligne-anomalie' : '') + (c.compte ? '' : ' bghc-ligne-ignoree') + '">' +
            cols.map(function (col) {
              var v = r[col.cle];
              var aff = col.format ? col.format(v, r) : v;
              var vide = v == null || v === '';
              return '<td' + (vide ? ' class="bghc-vide"' : '') + '>' + (vide ? '(vide)' : esc(aff)) + '</td>';
            }).join('') +
            '<td>' + (c.compte ? '<span class="bghc-oui">oui</span>' : '<span class="bghc-non">non</span>') +
              (c.raison ? ' <small>' + esc(c.raison) + '</small>' : '') + '</td>' +
            '<td>' + (anos.length ? anos.map(function (x) {
              return '<span class="bghc-tag bghc-tag-' + x.type + '">' + TYPES[x.type].court + '</span>';
            }).join(' ') : '<span class="bghc-tag bghc-tag-ok">RAS</span>') + '</td>' +
          '</tr>';
        }).join('') +
        '</tbody></table></div>';
    }

    function vuePreuve() {
      var o = officiel(), a = o.analyse;
      var now = new Date().toISOString();
      return '<section>' +
        '<h3>Règle de calcul</h3>' +
        '<p class="bghc-regle">' + esc(cfg.regle) + '</p>' +
        '<h3>Calcul de la valeur affichée</h3>' +
        '<pre class="bghc-formule" data-test="formule">' + esc(a.initial.detail) + '</pre>' +
        (o.acceptees.length ?
          '<p class="bghc-note">Des corrections ont été acceptées (voir le journal). Calcul après corrections :</p>' +
          '<pre class="bghc-formule">' + esc(o.calcul.detail) + '</pre>' : '') +
        (a.anomalies.length ?
          '<div class="bghc-encart bghc-encart-alerte">Le contrôle signale ' + pluriel(a.anomalies.length, 'anomalie') +
          ' dans ces données. Valeur probable après correction : <strong>' + esc(a.corrige.valeur) + '</strong>' +
          (a.estimation ? ' (estimation)' : '') + '. ' +
          '<button type="button" class="bghc-lien" data-action="onglet" data-onglet="rejeu">Voir le détail →</button></div>' :
          '<div class="bghc-encart bghc-encart-ok">Aucune anomalie détectée dans ces données.</div>') +
        '<h3>Données sources (' + a.rows.length + ' lignes)</h3>' +
        tableLignes(a.rows, a, a.initial) +
        '<p class="bghc-meta">Sources : ' + esc(cfg.sources || '') +
        '<br>Empreinte des données : <code>' + a.empreinte + '</code> · lues le ' + esc(fmtDate(now)) + '</p>' +
      '</section>';
    }

    function vueRejeu() {
      var rows = lignesScenario(etat.scenario);
      var a = analyser(rows);
      var mode = modeDe(etat.scenario);
      var simulation = etat.scenario !== 'reel';
      var ecart = a.corrige.valeur - a.initial.valeur;
      var sc = (cfg.scenarios || []).filter(function (s) { return s.id === etat.scenario; })[0];

      var puces = [{ id: 'reel', libelle: libelleScenario('reel') }].concat(cfg.scenarios || []).map(function (s) {
        return '<button type="button" class="bghc-puce" aria-pressed="' + (etat.scenario === s.id) + '" data-action="scenario" data-scenario="' + esc(s.id) + '">' +
          (s.id === 'reel' ? '● ' : '▶ Rejouer : ') + esc(s.libelle) + '</button>';
      }).join('');

      return '<section>' +
        '<h3>Choisir le cas à rejouer</h3>' +
        '<div class="bghc-puces">' + puces + '</div>' +
        '<p class="bghc-note">' + (simulation
          ? '<strong>Simulation.</strong> ' + esc(sc && sc.description || '') + ' Les décisions prises ici sont enregistrées dans le journal comme simulation et ne modifient pas le chiffre affiché.'
          : 'Données réelles utilisées par l\'application. Une décision prise ici s\'applique au chiffre affiché.') + '</p>' +

        '<div class="bghc-compare" data-test="comparaison">' +
          '<div class="bghc-case"><span>Résultat initial</span><strong data-test="initial">' + esc(a.initial.valeur) + '</strong><small>calculé sur les données telles quelles</small></div>' +
          '<div class="bghc-fleche" aria-hidden="true">→</div>' +
          '<div class="bghc-case bghc-case-corrige"><span>Résultat estimé après correction</span><strong data-test="corrige">' + esc(a.corrige.valeur) + '</strong><small>' +
            (a.anomalies.length ? 'si toutes les corrections proposées sont appliquées' : 'identique : rien à corriger') + '</small></div>' +
          '<div class="bghc-case bghc-case-ecart"><span>Écart</span><strong data-test="ecart">' + signe(ecart) + '</strong><small>' + esc(uniteDe(ecart) || '') + '</small></div>' +
        '</div>' +
        (a.estimation ? '<p class="bghc-note">* Une partie de la correction repose sur une estimation (voir le détail de chaque anomalie).</p>' : '') +

        '<h3>Anomalies détectées (' + a.anomalies.length + ')</h3>' +
        (a.anomalies.length ? a.anomalies.map(function (x) { return carteAnomalie(x, a, mode, simulation); }).join('')
          : '<div class="bghc-encart bghc-encart-ok">Aucune anomalie : le résultat peut être utilisé tel quel.</div>') +

        '<details class="bghc-details"><summary>Voir toutes les données de ce cas (' + a.rows.length + ' lignes)</summary>' +
          tableLignes(a.rows, a, a.initial) +
          '<p class="bghc-meta">Empreinte des données : <code>' + a.empreinte + '</code></p></details>' +
      '</section>';
    }

    function carteAnomalie(x, a, mode, simulation) {
      var d = derniereDecision(mode, x.cle);
      var formVisible = !d || etat.formOuvert[mode + '|' + x.cle];
      var idForm = 'f-' + empreinte(mode + x.cle);
      var err = etat.erreur[mode + '|' + x.cle];

      var statut = d
        ? '<div class="bghc-statut bghc-statut-' + d.decision + '">' +
            '<strong>' + DECISIONS[d.decision] + '</strong> le ' + esc(fmtDate(d.horodatage)) + ' par ' + esc(d.par) +
            '<br>Motif : « ' + esc(d.motif) + ' »' +
            (!formVisible ? ' <button type="button" class="bghc-lien" data-action="reviser" data-cle="' + esc(x.cle) + '">Revoir la décision</button>' : '') +
          '</div>'
        : '<div class="bghc-statut bghc-statut-attente"><strong>En attente de décision</strong></div>';

      var form = formVisible
        ? '<form class="bghc-form" data-cle="' + esc(x.cle) + '" novalidate>' +
            '<label for="' + idForm + '-m">Motif de votre décision <span aria-hidden="true">*</span></label>' +
            '<textarea id="' + idForm + '-m" name="motif" rows="2" required placeholder="Ex. : doublon confirmé avec la visiteuse par téléphone"></textarea>' +
            '<label for="' + idForm + '-p">Décidé par <span aria-hidden="true">*</span></label>' +
            '<input id="' + idForm + '-p" name="par" required value="' + esc(cfg.utilisateur || '') + '" placeholder="Votre nom ou rôle">' +
            (err ? '<p class="bghc-erreur" role="alert">' + esc(err) + '</p>' : '') +
            '<div class="bghc-actions">' +
              '<button type="submit" class="bghc-btn bghc-btn-accepter" data-decision="acceptee">✓ Accepter la correction (' + esc(x.avant) + ' → ' + esc(x.apresSeule) + ')</button>' +
              '<button type="submit" class="bghc-btn bghc-btn-verifier" data-decision="a_verifier">⚠ Laisser à vérifier</button>' +
            '</div>' +
          '</form>'
        : '';

      return '<article class="bghc-anomalie" data-type="' + x.type + '">' +
        '<header><span class="bghc-tag bghc-tag-' + x.type + '">' + TYPES[x.type].libelle + '</span> ' +
          '<span class="bghc-regle-nom">' + esc(x.regle) + '</span></header>' +
        '<p>' + esc(x.explication) + '</p>' +
        tableLignes(a.rows, a, a.initial, x.lignes) +
        '<div class="bghc-effet"><div><span>Correction proposée</span>' + esc(x.correction) + '</div>' +
          '<div><span>Effet de cette correction seule</span><strong>' + esc(x.avant) + ' → ' + esc(x.apresSeule) + '</strong> (' + signe(x.effet) + ' ' + esc(uniteDe(x.effet)) + ')' +
          (x.estimation ? ' <em>estimation</em>' : '') + '</div></div>' +
        statut + form +
      '</article>';
    }

    function vueJournal() {
      var lignes = journal.slice().reverse();
      return '<section>' +
        '<p class="bghc-note">Le journal est en <strong>ajout seul</strong> : revoir une décision ajoute une ligne, l\'ancienne reste visible. ' +
        'L\'empreinte identifie la version exacte des données sur laquelle la décision a été prise.</p>' +
        '<div class="bghc-actions">' +
          '<button type="button" class="bghc-btn bghc-btn-secondaire" data-action="export-json"' + (journal.length ? '' : ' disabled') + '>Exporter en JSON</button>' +
          '<button type="button" class="bghc-btn bghc-btn-secondaire" data-action="export-csv"' + (journal.length ? '' : ' disabled') + '>Exporter en CSV</button>' +
        '</div>' +
        (lignes.length ?
          '<div class="bghc-table-wrap"><table class="bghc-table bghc-journal" data-test="journal"><thead><tr>' +
            '<th>Date</th><th>Cas</th><th>Anomalie</th><th>Décision</th><th>Motif</th><th>Par</th><th>Valeur avant → après</th><th>Empreinte</th>' +
          '</tr></thead><tbody>' +
          lignes.map(function (e) {
            return '<tr>' +
              '<td>' + esc(fmtDate(e.horodatage)) + '</td>' +
              '<td>' + (e.mode === 'reel' ? 'Réel' : 'Simulation<br><small>' + esc(e.scenario) + '</small>') + '</td>' +
              '<td><span class="bghc-tag bghc-tag-' + esc(e.type) + '">' + esc(TYPES[e.type] ? TYPES[e.type].court : e.type) + '</span><br><small>' + esc(e.lignes.join(', ')) + '</small></td>' +
              '<td>' + esc(DECISIONS[e.decision]) + '</td>' +
              '<td>' + esc(e.motif) + '</td>' +
              '<td>' + esc(e.par) + '</td>' +
              '<td>' + esc(e.valeurAvant) + ' → ' + esc(e.valeurApres) + '</td>' +
              '<td><code>' + esc(e.empreinte) + '</code></td>' +
            '</tr>';
          }).join('') + '</tbody></table></div>'
          : '<div class="bghc-encart">Aucune décision enregistrée pour le moment.</div>') +
      '</section>';
    }

    /* ---------- décisions ---------- */

    function decider(cleA, decision, motif, par) {
      var mode = modeDe(etat.scenario);
      var k = mode + '|' + cleA;
      motif = (motif || '').trim(); par = (par || '').trim();
      if (motif.length < 5) { etat.erreur[k] = 'Indiquez un motif (5 caractères minimum) : il doit rester consultable.'; rendreDialog(); return; }
      if (!par) { etat.erreur[k] = 'Indiquez qui prend la décision.'; rendreDialog(); return; }

      var a = analyser(lignesScenario(etat.scenario));
      var x = a.anomalies.filter(function (y) { return y.cle === cleA; })[0];
      if (!x) return;

      var avant, apres;
      if (mode === 'reel') {
        avant = officiel().valeur;
      } else {
        avant = a.initial.valeur;
        apres = decision === 'acceptee' ? x.apresSeule : a.initial.valeur;
      }

      var entree = {
        id: 'D-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        horodatage: new Date().toISOString(),
        resultat: cfg.id,
        resultatLibelle: cfg.titre,
        mode: mode,
        scenario: libelleScenario(etat.scenario),
        anomalie: x.cle,
        type: x.type,
        regle: x.regle,
        lignes: x.lignes.slice(),
        explication: x.explication,
        correction: x.correction,
        estimation: x.estimation,
        valeurInitiale: x.avant,
        valeurProposee: x.apresSeule,
        decision: decision,
        motif: motif,
        par: par,
        empreinte: a.empreinte,
        valeurAvant: avant,
        valeurApres: apres
      };
      journal.push(entree);
      if (mode === 'reel') entree.valeurApres = officiel().valeur;
      store.ecrire(journal);

      delete etat.formOuvert[k];
      delete etat.erreur[k];
      rendreDialog();
      rendreWidget();
      if (typeof cfg.onDecision === 'function') {
        try { cfg.onDecision(Object.assign({}, entree)); } catch (e) { console.error('BGHControle onDecision :', e); }
      }
    }

    /* ---------- événements ---------- */

    var dernierBoutonDecision = null;

    dlg.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-action],[data-decision]');
      if (!b) { if (ev.target === dlg) fermer(); return; }
      if (b.hasAttribute('data-decision')) { dernierBoutonDecision = b.getAttribute('data-decision'); return; }
      var act = b.getAttribute('data-action');
      if (act === 'fermer') fermer();
      else if (act === 'onglet') { etat.onglet = b.getAttribute('data-onglet'); rendreDialog(); }
      else if (act === 'scenario') { etat.scenario = b.getAttribute('data-scenario'); rendreDialog(); }
      else if (act === 'reviser') { etat.formOuvert[modeDe(etat.scenario) + '|' + b.getAttribute('data-cle')] = true; rendreDialog(); }
      else if (act === 'export-json') telecharger('journal-' + cfg.id + '.json', JSON.stringify(journal, null, 2), 'application/json');
      else if (act === 'export-csv') telecharger('journal-' + cfg.id + '.csv', versCsv(journal), 'text/csv;charset=utf-8');
    });

    dlg.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.target;
      var decision = (ev.submitter && ev.submitter.getAttribute('data-decision')) || dernierBoutonDecision || 'a_verifier';
      decider(f.getAttribute('data-cle'), decision, f.elements.motif.value, f.elements.par.value);
    });

    function versCsv(j) {
      var cols = ['id', 'horodatage', 'resultat', 'mode', 'scenario', 'type', 'regle', 'lignes', 'correction', 'estimation',
        'valeurInitiale', 'valeurProposee', 'decision', 'motif', 'par', 'valeurAvant', 'valeurApres', 'empreinte'];
      var q = function (v) { v = Array.isArray(v) ? v.join(' ') : v; return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      return '﻿' + cols.join(';') + '\n' + j.map(function (e) { return cols.map(function (c) { return q(e[c]); }).join(';'); }).join('\n');
    }

    rendreWidget();

    return {
      rafraichir: function () { rendreWidget(); if (dlg.open) rendreDialog(); },
      ouvrir: ouvrir,
      fermer: fermer,
      journal: function () { return journal.slice(); },
      analyser: function (scenario) { var a = analyser(lignesScenario(scenario || 'reel')); return { initial: a.initial.valeur, corrige: a.corrige.valeur, anomalies: a.anomalies.length, empreinte: a.empreinte }; },
      valeurAffichee: function () { return officiel().valeur; },
      // Réservé à la démo : un vrai journal d'audit ne s'efface pas.
      reinitialiserJournal: function () { journal = []; store.ecrire(journal); etat.formOuvert = {}; etat.erreur = {}; this.rafraichir(); }
    };
  }

  global.BGHControle = { attacher: attacher, TYPES: TYPES, empreinte: empreinte };
})(typeof window !== 'undefined' ? window : this);
