"use client";

import { useState, useEffect } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, query, where, getDocs, setDoc, doc, onSnapshot, deleteDoc } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

interface UserProfile {
  uid: string;
  pseudo: string;
  email: string;
}

export default function FriendsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<UserProfile[]>([]);
  const [friends, setFriends] = useState<UserProfile[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        const q = query(collection(db, `users/${currentUser.uid}/friends`));
        const unsubFriends = onSnapshot(q, async (snap) => {
          const friendIds = snap.docs.map(d => d.id);
          if (friendIds.length > 0) {
            const friendsData = await Promise.all(friendIds.map(async (id) => {
              const qUser = query(collection(db, "users"), where("uid", "==", id));
              const docSnap = await getDocs(qUser);
              return docSnap.docs[0]?.data() as UserProfile;
            }));
            setFriends(friendsData.filter(Boolean));
          } else {
            setFriends([]);
          }
        });
        return () => unsubFriends();
      }
    });
    return () => unsub();
  }, []);

  const searchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim().length < 3) return alert("Tape au moins 3 lettres");
    const q = query(
      collection(db, "users"),
      where("pseudoLower", ">=", searchQuery.toLowerCase()),
      where("pseudoLower", "<=", searchQuery.toLowerCase() + "\uf8ff")
    );
    const snap = await getDocs(q);
    const results: UserProfile[] = [];
    snap.forEach(d => {
      if (d.id !== user?.uid) results.push(d.data() as UserProfile);
    });
    setSearchResults(results);
  };

  const addFriend = async (friendId: string) => {
    if (!user) return;
    await setDoc(doc(db, `users/${user.uid}/friends`, friendId), { addedAt: new Date().toISOString() });
    alert("Ami ajouté avec succès !");
  };

  const removeFriend = async (friendId: string) => {
    if (!user) return;
    await deleteDoc(doc(db, `users/${user.uid}/friends`, friendId));
  };

  if (!user) return <div className="p-12 text-center text-lg font-medium mt-12">Connecte-toi pour gérer ta liste d'amis TCG.</div>;

  return (
    <div className="w-full max-w-3xl flex flex-col gap-8 mt-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Jouer avec ses Amis</h1>

      <Card>
        <CardHeader>
          <CardTitle>Rechercher un joueur</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={searchUsers} className="flex gap-2">
            <Input 
              placeholder="Chercher par pseudo (ex: Zoro99)..." 
              value={searchQuery} 
              onChange={(e) => setSearchQuery(e.target.value)} 
            />
            <Button type="submit">Rechercher</Button>
          </form>
          
          <div className="mt-4 space-y-2">
            {searchResults.map(res => {
              const isAlreadyFriend = friends.some(f => f.uid === res.uid);
              return (
                <div key={res.uid} className="flex justify-between items-center p-3 border rounded-lg bg-card">
                  <div className="flex items-center gap-3">
                    <Avatar><AvatarFallback>{res.pseudo.substring(0, 2).toUpperCase()}</AvatarFallback></Avatar>
                    <span className="font-semibold">{res.pseudo}</span>
                  </div>
                  {isAlreadyFriend ? (
                    <Button variant="ghost" disabled>Déjà ami</Button>
                  ) : (
                    <Button variant="secondary" onClick={() => addFriend(res.uid)}>Ajouter</Button>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ma Liste d'Amis ({friends.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {friends.length === 0 ? <p className="text-muted-foreground text-sm">Tu n'as pas encore ajouté d'amis. Cherche-les avec la barre ci-dessus !</p> : null}
          {friends.map(friend => (
            <div key={friend.uid} className="flex justify-between items-center p-3 border rounded-lg bg-muted/20">
              <div className="flex items-center gap-3">
                <Avatar>
                  <AvatarFallback className="bg-primary text-primary-foreground font-bold">
                    {friend.pseudo.substring(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="font-semibold text-lg">{friend.pseudo}</span>
              </div>
              <Button variant="ghost" className="text-red-500 hover:text-red-600 hover:bg-red-500/10" onClick={() => removeFriend(friend.uid)}>
                Retirer
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
