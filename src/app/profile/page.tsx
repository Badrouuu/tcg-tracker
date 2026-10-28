"use client";

import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";

export default function ProfilePage() {
  const [user, setUser] = useState<User | null>(null);
  const [pseudo, setPseudo] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [city, setCity] = useState("");
  const [hasCar, setHasCar] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const userDoc = await getDoc(doc(db, "users", currentUser.uid));
        if (userDoc.exists()) {
          const data = userDoc.data();
          setPseudo(data.pseudo || currentUser.displayName || "");
          setAvatarUrl(data.avatarUrl || "");
          setCity(data.city || "");
          setHasCar(data.hasCar || false);
        } else {
          // Fallback pseudo si le doc n'existe pas
          setPseudo(currentUser.displayName || "");
        }
      }
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      // On utilise setDoc avec merge:true (Upsert) plutôt que updateDoc
      // Cela évite l'erreur "NOT_FOUND" si le document n'a pas été créé lors de l'inscription (anciens comptes)
      await setDoc(doc(db, "users", user.uid), {
        avatarUrl,
        city,
        hasCar,
        pseudo: pseudo || "Joueur" // On s'assure d'avoir un pseudo
      }, { merge: true });
      
      toast.success("Profil mis à jour avec succès !");
    } catch (err) {
      console.error(err);
      toast.error("Erreur lors de la sauvegarde du profil.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center p-12"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div></div>;
  if (!user) return <div className="text-center p-12 font-medium">Connecte-toi pour configurer ton profil.</div>;

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col gap-8 mt-8">
      <h1 className="text-3xl font-extrabold tracking-tight">Mon Profil</h1>
      
      <Card>
        <CardHeader>
          <CardTitle>Mes informations de joueur</CardTitle>
          <CardDescription>Ces informations seront affichées si tu proposes des covoiturages pour des tournois.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-6">
            
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
              <Avatar className="h-24 w-24 border shadow-sm">
                <AvatarImage src={avatarUrl} alt={pseudo} className="object-cover" />
                <AvatarFallback className="text-2xl font-bold bg-primary text-primary-foreground">
                  {pseudo.substring(0, 2).toUpperCase() || "?"}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-2 flex-1 w-full">
                <Label htmlFor="avatarUrl">Lien URL de ta photo (Optionnel)</Label>
                <Input 
                  id="avatarUrl" 
                  type="url" 
                  placeholder="https://..." 
                  value={avatarUrl} 
                  onChange={e => setAvatarUrl(e.target.value)} 
                />
                <p className="text-xs text-muted-foreground">Colle l'adresse (URL) d'une image existante sur internet pour le MVP.</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Pseudo</Label>
              <Input value={pseudo} disabled className="bg-muted text-muted-foreground font-medium" />
              <p className="text-xs text-muted-foreground">Le pseudo est unique et ne peut pas être modifié.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="city">Ville de résidence (départ de tes covoiturages)</Label>
              <Input 
                id="city" 
                placeholder="Ex: Lyon, France" 
                value={city} 
                onChange={e => setCity(e.target.value)} 
                required
              />
            </div>

            <div className="flex items-start space-x-3 border p-4 rounded-lg bg-muted/20">
              <Checkbox id="hasCar" checked={hasCar} onCheckedChange={(c) => setHasCar(c as boolean)} className="mt-1" />
              <div className="space-y-1 leading-none">
                <Label htmlFor="hasCar" className="font-semibold cursor-pointer text-base">
                  Je suis véhiculé(e) 🚗
                </Label>
                <p className="text-sm text-muted-foreground leading-snug">
                  Coche cette case si tu as le permis, une voiture, et que tu acceptes d'emmener des joueurs avec toi lors des déplacements.
                </p>
              </div>
            </div>

            <Button type="submit" disabled={saving} className="w-full font-bold">
              {saving ? "Sauvegarde..." : "Enregistrer les modifications"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Monétisation (Si véhiculé) */}
      {hasCar && (
        <Card className="mt-8 border-primary/20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">💳 Mes Revenus (Stripe)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground mb-4">
              Pour recevoir l'argent de tes passagers de manière sécurisée (sans cash), tu dois configurer ton compte bancaire via notre partenaire Stripe.
            </p>
            <Button 
              className="bg-[#635BFF] hover:bg-[#4b45cc] text-white font-bold"
              onClick={async () => {
                try {
                  const res = await fetch("/api/stripe/onboarding", {
                    method: "POST",
                    body: JSON.stringify({ userId: user?.uid }),
                  });
                  const data = await res.json();
                  if (data.url) {
                    window.location.href = data.url;
                  } else {
                    toast.error(`Erreur Stripe: ${data.error || "Impossible de créer le lien."}`);
                  }
                } catch (e: any) {
                  toast.error(`Erreur réseau: ${e.message}`);
                }
              }}
            >
              Configurer mes paiements
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
