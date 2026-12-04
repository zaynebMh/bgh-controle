# Défi BGH : « Peut-on se fier à ce chiffre ? »

**Sujet national :** le musée des réussites de l'Humanité, 2006 → 2046
**Résultat contrôlé :** le nombre de **places libres** d'une visite guidée
**Contrôle :** détection des doublons, des données manquantes et des données incohérentes dans les réservations, avec correction proposée, décision de l'utilisateur et journal.

Technologies libres : HTML, CSS et JavaScript sans dépendance ni framework (licence MIT). Aucune IA n'est utilisée : chaque correction est déterministe et vérifiable.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `bgh-controle.js` | Module générique : widget du résultat, fenêtre de contrôle (3 onglets), décisions, journal, exports. Ne pas modifier. |
| `bgh-controle.css` | Styles du module. Thème modifiable par les variables `--bghc-*`. |
| `controle-places-visite.js` | **Adaptateur métier** : règle de calcul, contrôles, cas à rejouer. **C'est le seul fichier à adapter.** |
| `demo.html` | Page de démonstration (une page de réservation du musée). |
| `demo-autonome.html` | La même démo dans un seul fichier, à ouvrir sans serveur. |

## Intégration dans votre application (environ 10 minutes)

1. Copiez les trois fichiers `bgh-controle.*` et `controle-places-visite.js` dans votre dossier statique.
2. À l'endroit où votre page affiche le nombre de places, mettez un conteneur :
   ```html
   <link rel="stylesheet" href="bgh-controle.css">
   <div id="places-libres"></div>
   <script src="bgh-controle.js"></script>
   <script src="controle-places-visite.js"></script>
   ```
3. Branchez vos vraies données :
   ```js
   const controle = BGHControle.attacher('#places-libres', ControlePlacesVisite.config({
     utilisateur: 'Accueil du musée',
     lignes: () => mesReservations,            // tableau de vos réservations
     onDecision: (d) => fetch('/api/controle/decisions', {
       method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d)
     })
   }));
   // après chaque changement de données :
   controle.rafraichir();
   ```
   Chaque réservation a la forme `{ ref, creneau, visiteur, email, personnes, billets, statut, canal, creeLe }`.
   Si vos champs ont d'autres noms, renommez-les dans `controle-places-visite.js`, ou faites la correspondance dans `lignes: () => ...`.
   Pensez aussi à changer `CRENEAU` (identifiant, libellé, capacité).

**Framework (React, Vue, etc.) :** appelez `BGHControle.attacher(ref.current, config)` une fois le composant monté, puis `controle.rafraichir()` quand les données changent.

**Autre résultat que des places libres :** gardez `bgh-controle.*` et écrivez un adaptateur avec la même forme :
`calculer(lignes) → { valeur, detail, compte }`, plus une liste de `controles`. Chaque contrôle a une méthode `detecter(lignes)`, qui renvoie `{ lignes, explication, correction, estimation, corriger(lignes) }`.

## Ce qui répond aux trois attendus

| Attendu BGH | Où le montrer |
| --- | --- |
| 1. Données sources et règle de calcul | Onglet **1 · D'où vient ce chiffre** : la règle en clair, le calcul détaillé (`30 − (4 + 2 + 3 + 2 + 5 + 1 + 1) = 12`), chaque réservation avec « compté ? oui ou non, et pourquoi », et l'empreinte des données. |
| 2. Rejouer une incohérence et comparer | Onglet **2 · Anomalies et correction** : données actuelles ou trois cas à rejouer. Comparaison **résultat initial → résultat estimé après correction → écart**, et l'effet de chaque correction prise seule. |
| 3. Accepter ou laisser à vérifier, avec un motif consultable | Le même onglet : un motif est obligatoire, ainsi que le nom de qui décide. Onglet **3 · Journal** : journal en ajout seul (date, cas, anomalie, décision, motif, auteur, valeur avant → après, empreinte), exportable en JSON et en CSV. Sur la page, le chiffre affiche « Corrigé » ou « À vérifier ». |

## Les calculs (vérifiés par un test automatique)

Capacité du créneau : 30 places.

| Cas | Initial | Après correction | Pourquoi |
| --- | --- | --- | --- |
| Données actuelles | **12** | **13** | R-1048 double R-1047 (même e-mail, 3 s d'écart, aucun billet émis) : 1 personne comptée deux fois. |
| + donnée manquante | 12 | 10 | Doublon : +1 place. R-1052 (API partenaire) n'a pas de nombre de personnes, compté pour 0 : estimé à 3 d'après les 3 billets émis, donc −3 places. |
| + donnée incohérente | 14 | 11 | R-1053 indique −2 personnes, ce qui crée 2 places fictives (+2 sur le chiffre affiché). Doublon : +1. Correction de R-1053 par les 2 billets émis : −4. |
| Les trois ensemble | 14 | 8 | 30 − (17 + 3 + 2) = 8. |

Les corrections qui reposent sur une valeur estimée sont marquées « estimation ». Pour estimer, on recoupe avec une seconde source, la billetterie. Si elle ne donne rien : au moins 1 personne pour une donnée manquante, ligne exclue pour une donnée incohérente.

## Script de démonstration pour le jury (2 minutes)

1. **La page de réservation** : « 12 places libres », avec le badge « ⚠ 1 anomalie détectée · valeur probable : 13 ».
2. **Vérifier ce chiffre → onglet 1** : « Voici la règle, voici le calcul ligne par ligne. R-1047 et R-1048 sont signalées. »
3. **Onglet 2** : 12 → 13, écart +1. Lire l'explication du doublon.
4. Cliquer sur **Accepter la correction** sans motif : le module refuse. Saisir « Doublon confirmé : double clic sur Payer », puis accepter.
5. **Retour à la page** : « 13 places », avec « valeur brute calculée : 12 » barrée et le badge « Corrigé (12 → 13) ».
6. **Onglet 2, Rejouer : les trois anomalies ensemble** : 14 → 8. Laisser la donnée manquante « à vérifier », avec le motif « appeler l'office de tourisme ».
7. **Onglet 3 · Journal** : les deux décisions, avec motif, auteur, valeurs et empreinte. La simulation n'a pas modifié le chiffre affiché. Exporter en CSV.
8. Bonus : cliquer sur **Réserver pour 2 personnes**. Le chiffre est recalculé et la correction acceptée reste appliquée, car la décision porte sur l'anomalie et non sur un chiffre figé.

Pour rejouer la démo depuis le début, utilisez « Remettre la démo à zéro » en bas de la page. En production, il faut retirer ce bouton : un journal d'audit ne s'efface pas.
