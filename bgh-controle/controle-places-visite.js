/*
 * Adaptateur métier : « places libres d'une visite guidée » du musée.
 * C'est le seul fichier à adapter à votre application : remplacez lireReservations()
 * par la lecture de vos vraies données (API, base, état de votre front).
 */
(function (global) {
  'use strict';

  var CRENEAU = {
    id: 'VG-2026-12-05-15H',
    libelle: 'Samedi 5 décembre · 15 h 00',
    capacite: 30
  };

  // --- Données de démonstration (à remplacer par vos données) ---------------
  var RESERVATIONS = [
    { ref: 'R-1039', creneau: CRENEAU.id, visiteur: 'Camille Dubreuil', email: 'camille.dubreuil@exemple.fr', personnes: 4, billets: 4, statut: 'confirmée', canal: 'site web', creeLe: '2026-12-02T10:14:03' },
    { ref: 'R-1040', creneau: CRENEAU.id, visiteur: 'Yanis Roux',       email: 'y.roux@exemple.fr',          personnes: 2, billets: 2, statut: 'confirmée', canal: 'site web', creeLe: '2026-12-02T14:40:51' },
    { ref: 'R-1041', creneau: CRENEAU.id, visiteur: 'Famille Ndiaye',   email: 'ndiaye.famille@exemple.fr',  personnes: 3, billets: 3, statut: 'confirmée', canal: 'site web', creeLe: '2026-12-02T19:03:27' },
    { ref: 'R-1043', creneau: CRENEAU.id, visiteur: 'Inès Moreau',      email: 'ines.moreau@exemple.fr',     personnes: 3, billets: 0, statut: 'annulée',   canal: 'site web', creeLe: '2026-12-03T08:55:10' },
    { ref: 'R-1044', creneau: CRENEAU.id, visiteur: 'Lucas Bernard',    email: 'lucas.b@exemple.fr',         personnes: 2, billets: 2, statut: 'confirmée', canal: 'guichet',  creeLe: '2026-12-03T11:21:46' },
    { ref: 'R-1046', creneau: CRENEAU.id, visiteur: 'Club des aînés',   email: 'club.aines@exemple.fr',      personnes: 5, billets: 5, statut: 'confirmée', canal: 'téléphone', creeLe: '2026-12-03T16:02:00' },
    // Double envoi du formulaire : même visiteuse, 3 secondes d'écart, aucun billet émis pour la seconde ligne.
    { ref: 'R-1047', creneau: CRENEAU.id, visiteur: 'Sofia Almeida',    email: 'sofia.almeida@exemple.fr',   personnes: 1, billets: 1, statut: 'confirmée', canal: 'site web', creeLe: '2026-12-03T21:07:42' },
    { ref: 'R-1048', creneau: CRENEAU.id, visiteur: 'Sofia Almeida',    email: 'sofia.almeida@exemple.fr',   personnes: 1, billets: 0, statut: 'confirmée', canal: 'site web', creeLe: '2026-12-03T21:07:45' }
  ];

  function lireReservations() { return RESERVATIONS; }

  // --- Règle de calcul : exactement celle de l'application -------------------
  // Comportement actuel de l'app : une valeur vide compte pour 0 personne (Number(null) || 0).
  function calculer(rows) {
    var cap = CRENEAU.capacite, somme = 0, termes = [], compte = {};
    rows.forEach(function (r) {
      if (r.creneau !== CRENEAU.id) { compte[r.ref] = { compte: false, raison: 'autre créneau' }; return; }
      if (r.statut !== 'confirmée') { compte[r.ref] = { compte: false, raison: 'réservation ' + r.statut }; return; }
      if (r._exclu) { compte[r.ref] = { compte: false, raison: r._exclu }; return; }
      var vide = r.personnes == null || r.personnes === '';
      var n = Number(r.personnes) || 0;
      somme += n;
      termes.push((n < 0 ? '(−' + (-n) + ')' : String(n)) + (vide ? ' [vide]' : '') + (r._estime ? '*' : ''));
      compte[r.ref] = { compte: true, raison: n + ' pers.' + (vide ? ' (vide → 0)' : '') + (r._estime ? ' (estimé)' : '') };
    });
    var valeur = cap - somme;
    return {
      valeur: valeur,
      compte: compte,
      detail:
        'places libres = capacité − personnes des réservations confirmées\n' +
        '             = ' + cap + ' − (' + (termes.join(' + ') || '0') + ')\n' +
        '             = ' + cap + ' − ' + somme + '\n' +
        '             = ' + valeur +
        (termes.some(function (t) { return t.indexOf('*') >= 0; }) ? '\n(* valeur estimée par le contrôle)' : '')
    };
  }

  function comptee(r) { return r.creneau === CRENEAU.id && r.statut === 'confirmée' && !r._exclu; }
  function remplacer(rows, ref, modif) {
    return rows.map(function (r) { return r.ref === ref ? Object.assign({}, r, modif) : r; });
  }

  // --- Contrôles ---------------------------------------------------------------
  var controles = [
    {
      id: 'doublon-envoi',
      type: 'doublon',
      libelle: 'Même visiteur, même créneau, même nombre de personnes, à moins de 2 minutes d\'écart',
      detecter: function (rows) {
        var groupes = {}, res = [];
        rows.filter(comptee).forEach(function (r) {
          if (!r.email) return;
          var k = r.email.toLowerCase() + '|' + r.personnes;
          (groupes[k] = groupes[k] || []).push(r);
        });
        Object.keys(groupes).forEach(function (k) {
          var g = groupes[k].slice().sort(function (a, b) { return a.creeLe.localeCompare(b.creeLe); });
          for (var i = 1; i < g.length; i++) {
            var orig = g[i - 1], dup = g[i];
            var dt = Math.round((Date.parse(dup.creeLe) - Date.parse(orig.creeLe)) / 1000);
            if (dt > 120) continue;
            var n = Number(dup.personnes) || 0;
            res.push({
              lignes: [orig.ref, dup.ref],
              explication:
                orig.ref + ' et ' + dup.ref + ' ont le même e-mail (' + orig.email + '), le même créneau et le même nombre de personnes (' +
                orig.personnes + '), et ont été créées à ' + dt + ' s d\'intervalle.' +
                (dup.billets === 0 ? ' La billetterie n\'a émis aucun billet pour ' + dup.ref + '.' : '') +
                ' C\'est très probablement un double envoi du formulaire : la même réservation est comptée deux fois, ce qui retire ' +
                n + ' place' + (n > 1 ? 's' : '') + ' à tort.',
              correction: 'Ne compter que ' + orig.ref + ' ; marquer ' + dup.ref + ' comme doublon.',
              estimation: false,
              corriger: function (rs) { return remplacer(rs, dup.ref, { _exclu: 'doublon de ' + orig.ref }); }
            });
          }
        });
        return res;
      }
    },
    {
      id: 'personnes-manquant',
      type: 'manquante',
      libelle: 'Réservation confirmée sans nombre de personnes',
      detecter: function (rows) {
        return rows.filter(comptee).filter(function (r) { return r.personnes == null || r.personnes === ''; }).map(function (r) {
          var b = Number(r.billets) || 0;
          var estime = b > 0 ? b : 1;
          return {
            lignes: [r.ref],
            explication:
              'La réservation ' + r.ref + ' (' + r.canal + ') n\'indique pas le nombre de personnes. ' +
              'Le calcul actuel la compte pour 0 personne : le nombre de places libres affiché est donc trop optimiste.',
            correction: b > 0
              ? 'Estimer à ' + b + ' personne' + (b > 1 ? 's' : '') + ' d\'après les ' + b + ' billet' + (b > 1 ? 's' : '') + ' émis par la billetterie.'
              : 'Compter au moins 1 personne (une réservation confirmée a au moins un visiteur).',
            estimation: true,
            corriger: function (rs) { return remplacer(rs, r.ref, { personnes: estime, _estime: true }); }
          };
        });
      }
    },
    {
      id: 'personnes-incoherent',
      type: 'incoherente',
      libelle: 'Nombre de personnes impossible (négatif, non entier ou supérieur à la capacité)',
      detecter: function (rows) {
        return rows.filter(comptee).filter(function (r) {
          if (r.personnes == null || r.personnes === '') return false;
          var n = Number(r.personnes);
          return !Number.isInteger(n) || n < 0 || n > CRENEAU.capacite;
        }).map(function (r) {
          var n = Number(r.personnes);
          var b = Number(r.billets) || 0;
          var utiliseBillets = b > 0 && b <= CRENEAU.capacite;
          var pourquoi = n < 0
            ? 'Un nombre négatif est impossible : le calcul soustrait ' + n + ', ce qui crée ' + (-n) + ' place' + (-n > 1 ? 's' : '') + ' fictive' + (-n > 1 ? 's' : '') + '.'
            : n > CRENEAU.capacite ? 'Ce nombre dépasse la capacité du créneau (' + CRENEAU.capacite + ').'
            : 'Un nombre de personnes doit être entier.';
          return {
            lignes: [r.ref],
            explication: 'La réservation ' + r.ref + ' (' + r.canal + ') indique ' + r.personnes + ' personnes. ' + pourquoi +
              (utiliseBillets ? ' La billetterie a émis ' + b + ' billet' + (b > 1 ? 's' : '') + ' pour cette réservation.' : ''),
            correction: utiliseBillets
              ? 'Utiliser les ' + b + ' billets émis (erreur de saisie probable).'
              : 'Ne pas compter cette ligne jusqu\'à vérification.',
            estimation: true,
            corriger: function (rs) {
              return utiliseBillets ? remplacer(rs, r.ref, { personnes: b, _estime: true })
                                    : remplacer(rs, r.ref, { _exclu: 'incohérence à vérifier' });
            }
          };
        });
      }
    }
  ];

  // --- Cas à rejouer -----------------------------------------------------------
  var LIGNE_MANQUANTE = { ref: 'R-1052', creneau: CRENEAU.id, visiteur: 'Office de tourisme', email: 'resa@office-tourisme.exemple', personnes: null, billets: 3, statut: 'confirmée', canal: 'API partenaire', creeLe: '2026-12-04T01:12:09' };
  var LIGNE_INCOHERENTE = { ref: 'R-1053', creneau: CRENEAU.id, visiteur: 'Groupe (saisie guichet)', email: '', personnes: -2, billets: 2, statut: 'confirmée', canal: 'guichet', creeLe: '2026-12-04T02:30:55' };

  var scenarios = [
    { id: 'manquante', libelle: 'donnée manquante',
      description: 'On ajoute une réservation reçue par l\'API d\'un partenaire, sans nombre de personnes.',
      lignes: function (b) { return b.concat([Object.assign({}, LIGNE_MANQUANTE)]); } },
    { id: 'incoherente', libelle: 'donnée incohérente',
      description: 'On ajoute une réservation saisie au guichet avec « −2 personnes ».',
      lignes: function (b) { return b.concat([Object.assign({}, LIGNE_INCOHERENTE)]); } },
    { id: 'cumul', libelle: 'les trois anomalies ensemble',
      description: 'Doublon, donnée manquante et donnée incohérente en même temps.',
      lignes: function (b) { return b.concat([Object.assign({}, LIGNE_MANQUANTE), Object.assign({}, LIGNE_INCOHERENTE)]); } }
  ];

  global.ControlePlacesVisite = {
    CRENEAU: CRENEAU,
    RESERVATIONS: RESERVATIONS,
    config: function (options) {
      options = options || {};
      return {
        id: 'places-libres-' + CRENEAU.id,
        titre: 'Places libres',
        contexte: 'visite guidée du ' + CRENEAU.libelle,
        unite: 'place',
        unitePluriel: 'places',
        utilisateur: options.utilisateur || '',
        regle: 'Places libres = capacité du créneau (' + CRENEAU.capacite + ') − somme des personnes des réservations confirmées pour ce créneau. ' +
               'Les réservations annulées ou d\'un autre créneau ne sont pas comptées.',
        sources: 'Module Réservations (nombre de personnes, statut, créneau) · Billetterie (billets émis : utilisée uniquement par le contrôle pour estimer une valeur manquante ou incohérente).',
        libelleReel: 'Données actuelles',
        colonnes: [
          { cle: 'ref', libelle: 'Réf.' },
          { cle: 'visiteur', libelle: 'Visiteur' },
          { cle: 'email', libelle: 'E-mail' },
          { cle: 'personnes', libelle: 'Personnes' },
          { cle: 'billets', libelle: 'Billets émis' },
          { cle: 'statut', libelle: 'Statut' },
          { cle: 'canal', libelle: 'Canal' },
          { cle: 'creeLe', libelle: 'Créée le', format: function (v) { return v ? v.replace('T', ' ') : v; } }
        ],
        cleLigne: function (r) { return r.ref; },
        lignes: options.lignes || lireReservations,
        calculer: calculer,
        controles: controles,
        scenarios: scenarios,
        onDecision: options.onDecision
      };
    }
  };
})(window);
