import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";

export default function TermsPage() {
  return (
    <div className="w-full max-w-4xl flex flex-col gap-8 my-8 text-foreground">
      <h1 className="text-3xl font-extrabold tracking-tight">Conditions Générales d'Utilisation & Mentions Légales</h1>
      
      <Card>
        <CardHeader>
          <CardTitle>1. Présentation de la Plateforme</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>
            <strong>TCG Tracker</strong> est une plateforme communautaire indépendante permettant aux joueurs de jeux de cartes à collectionner (One Piece, Pokémon, Riftbound, etc.) de suivre les dates d'ouverture des billetteries de tournois et d'organiser des covoiturages partagés sans but lucratif.
          </p>
          <p>
            TCG Tracker n'est affilié, sponsorisé ni approuvé par Bandai, Nintendo, The Pokémon Company ou Riot Games. Toutes les marques déposées appartiennent à leurs propriétaires respectifs.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Règles du Covoiturage & Partage de Frais</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>
            Conformément à la législation française (Article L. 3132-1 du Code des transports), le service de covoiturage proposé sur TCG Tracker est strictement limité au <strong>partage de frais</strong> réels (essence, péages, usure normale du véhicule).
          </p>
          <p>
            Les conducteurs s'engagent à ne pas réaliser de bénéfice sur leurs trajets. Le conducteur certifie être en possession d'un permis de conduire valide et d'une police d'assurance automobile en règle couvrant les passagers transportés.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Paiements & Politique de Remboursement</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>
            Les paiements entre passagers et conducteurs sont sécurisés par notre partenaire certifié <strong>Stripe Connect</strong>.
          </p>
          <p>
            En cas d'annulation du trajet par le conducteur, les passagers sont <strong>intégralement remboursés</strong> de manière automatique sur leur carte bancaire d'origine. Les passagers peuvent annuler sans frais jusqu'au départ du voyage depuis l'onglet "Mes Trajets".
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>4. Protection des Données Personnelles (RGPD)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>
            Les seules données collectées sont celles strictement nécessaires au fonctionnement du service (pseudo, adresse e-mail, localisation géographique approximative et avis communautaires). Aucune donnée bancaire n'est stockée sur nos serveurs.
          </p>
          <p>
            Conformément au RGPD, vous disposez d'un droit d'accès, de rectification et de suppression de vos données en nous contactant directement via l'application.
          </p>
        </CardContent>
      </Card>

      <div className="text-center mt-4">
        <Link href="/" className="text-primary hover:underline text-sm font-semibold">
          ← Revenir à l'accueil
        </Link>
      </div>
    </div>
  );
}
