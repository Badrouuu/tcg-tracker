import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";

export default function TermsPage() {
  return (
    <div className="w-full max-w-4xl flex flex-col gap-8 my-8 text-foreground">
      <h1 className="text-3xl font-extrabold tracking-tight">Mentions Légales & Informations</h1>

      <Card>
        <CardHeader>
          <CardTitle>1. Présentation de la Plateforme</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>
            <strong>TCG Tracker</strong> est un outil communautaire indépendant permettant aux joueurs de jeux de cartes à collectionner (One Piece Card Game, Pokémon, Riftbound) de suivre les dates des tournois majeurs, les ouvertures de billetteries et de recevoir des rappels sur Discord.
          </p>
          <p>
            TCG Tracker n&apos;est ni affilié, ni sponsorisé, ni approuvé par Bandai, Nintendo, The Pokémon Company ou Riot Games. Toutes les marques citées appartiennent à leurs propriétaires respectifs.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Données & Confidentialité</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          <p>
            TCG Tracker ne nécessite aucun compte utilisateur et ne collecte aucune donnée personnelle. Seule votre préférence de langue et de fuseau horaire peut être enregistrée localement dans votre navigateur (<code>localStorage</code>).
          </p>
        </CardContent>
      </Card>

      <div className="text-center mt-4">
        <Link href="/" className="text-primary hover:underline text-sm font-semibold">
          ← Revenir au calendrier
        </Link>
      </div>
    </div>
  );
}
