"use client";

import { useState } from "react";
import { auth, db } from "@/lib/firebase";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pseudo, setPseudo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        if (pseudo.trim().length < 3) throw new Error("Le pseudo doit faire au moins 3 caractères.");
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        
        // Mettre à jour le profil Firebase Auth
        await updateProfile(user, { displayName: pseudo });
        
        // Créer le document du joueur dans Firestore
        await setDoc(doc(db, "users", user.uid), {
          uid: user.uid,
          pseudo: pseudo,
          pseudoLower: pseudo.toLowerCase(), // Pour faciliter la recherche insensible à la casse
          email: user.email,
          createdAt: new Date().toISOString()
        });
      }
      router.push("/");
    } catch (err: any) {
      let msg = err.message || "Une erreur est survenue.";
      if (err.code === "auth/invalid-credential") msg = "Email ou mot de passe incorrect.";
      if (err.code === "auth/email-already-in-use") msg = "Cet email est déjà utilisé.";
      if (err.code === "auth/weak-password") msg = "Le mot de passe doit faire au moins 6 caractères.";
      setError(msg);
    }
  };

  return (
    <div className="flex justify-center items-center flex-1 w-full mt-12">
      <Card className="w-[400px]">
        <CardHeader>
          <CardTitle>{isLogin ? "Connexion" : "Créer un compte"}</CardTitle>
          <CardDescription>
            {isLogin ? "Connecte-toi pour gérer tes alertes." : "Inscris-toi pour ne plus rater aucun tournoi."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAuth} className="space-y-4">
            {!isLogin && (
              <div className="space-y-2">
                <Label htmlFor="pseudo">Pseudo de Joueur</Label>
                <Input 
                  id="pseudo" 
                  type="text" 
                  placeholder="Zoro99" 
                  required={!isLogin} 
                  value={pseudo} 
                  onChange={e => setPseudo(e.target.value)} 
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input 
                id="email" 
                type="email" 
                placeholder="joueur@tcg.com" 
                required 
                value={email} 
                onChange={e => setEmail(e.target.value)} 
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Mot de passe</Label>
              <Input 
                id="password" 
                type="password" 
                required 
                value={password} 
                onChange={e => setPassword(e.target.value)} 
              />
            </div>
            {error && <p className="text-sm font-medium text-red-500">{error}</p>}
            <Button type="submit" className="w-full font-bold">
              {isLogin ? "Se connecter" : "S'inscrire"}
            </Button>
          </form>
        </CardContent>
        <CardFooter className="flex justify-center border-t p-4">
          <Button variant="ghost" className="text-sm text-muted-foreground" onClick={() => setIsLogin(!isLogin)}>
            {isLogin ? "Pas encore de compte ? S'inscrire" : "Déjà un compte ? Se connecter"}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
