"use client";

import { useEffect, useState, useRef } from "react";
import { auth, db } from "@/lib/firebase";
import { collection, query, where, getDocs, doc, updateDoc, deleteDoc, onSnapshot, getDoc, addDoc } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { toast } from "sonner";

interface Carpool {
  id: string;
  eventId: string;
  fromCity: string;
  departureDate: string;
  seats: number;
  price?: number;
  driverId?: string;
  driverPseudo?: string;
}

interface Application {
  id: string;
  carpoolId: string;
  driverId: string;
  passengerId: string;
  passengerPseudo: string;
  status: "pending" | "accepted" | "rejected" | "paid";
  appliedAt: string;
  negotiatedPrice?: number;
  agreedPrice?: number;
}

interface Message {
  id: string;
  applicationId: string;
  senderId: string;
  senderPseudo: string;
  text: string;
  createdAt: string;
  isSystem?: boolean;
}

export default function MyTripsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  
  // As Driver
  const [myCarpools, setMyCarpools] = useState<Carpool[]>([]);
  const [receivedApps, setReceivedApps] = useState<Application[]>([]);
  
  // As Passenger
  const [sentApps, setSentApps] = useState<Application[]>([]);
  const [associatedCarpools, setAssociatedCarpools] = useState<Record<string, Carpool>>({});

  // Chat State
  const [chatOpen, setChatOpen] = useState(false);
  const [activeApp, setActiveApp] = useState<Application | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  // Négociation State
  const [negoOpen, setNegoOpen] = useState(false);
  const [negoPrice, setNegoPrice] = useState<number | "">("");

  // Review State
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewApp, setReviewApp] = useState<Application | null>(null);
  const [reviewCarpool, setReviewCarpool] = useState<Carpool | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        // 1. Fetch trajets que je conduis
        const qCarpools = query(collection(db, "carpools"), where("driverId", "==", currentUser.uid));
        const unsubCarpools = onSnapshot(qCarpools, (snap) => {
          setMyCarpools(snap.docs.map(d => ({ id: d.id, ...d.data() } as Carpool)));
        });

        // 2. Fetch candidatures reçues
        const qReceived = query(collection(db, "carpool_applications"), where("driverId", "==", currentUser.uid));
        const unsubReceived = onSnapshot(qReceived, (snap) => {
          setReceivedApps(snap.docs.map(d => ({ id: d.id, ...d.data() } as Application)));
          // Update activeApp if it changes in background
          setActiveApp(prev => prev ? snap.docs.find(d => d.id === prev.id)?.data() as Application || prev : prev);
        });

        // 3. Fetch candidatures envoyées
        const qSent = query(collection(db, "carpool_applications"), where("passengerId", "==", currentUser.uid));
        const unsubSent = onSnapshot(qSent, async (snap) => {
          const apps = snap.docs.map(d => ({ id: d.id, ...d.data() } as Application));
          setSentApps(apps);
          setActiveApp(prev => prev ? apps.find(a => a.id === prev.id) || prev : prev);
          
          const carpoolIds = [...new Set(apps.map(a => a.carpoolId))];
          const map: Record<string, Carpool> = {};
          if (carpoolIds.length > 0) {
            const allCpSnap = await getDocs(collection(db, "carpools"));
            allCpSnap.forEach(d => {
              if (carpoolIds.includes(d.id)) map[d.id] = d.data() as Carpool;
            });
          }
          setAssociatedCarpools(map);
        });

        setLoading(false);
        return () => { unsubCarpools(); unsubReceived(); unsubSent(); };
      } else {
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // Chat Effect
  useEffect(() => {
    if (!chatOpen || !activeApp) return;
    const q = query(collection(db, "messages"), where("applicationId", "==", activeApp.id));
    const unsub = onSnapshot(q, (snap) => {
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() } as Message));
      msgs.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      setMessages(msgs);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    });
    return () => unsub();
  }, [chatOpen, activeApp?.id]); // depend on id to avoid infinite loop

  const handleAppStatus = async (appId: string, status: "accepted" | "rejected") => {
    try {
      await updateDoc(doc(db, "carpool_applications", appId), { status });
    } catch (e) {
      alert("Erreur lors de la mise à jour.");
    }
  };

  const cancelApplication = async (appId: string) => {
    if (!confirm("Veux-tu vraiment annuler cette réservation ? (Si tu as payé, tu seras automatiquement remboursé)")) return;
    try {
      const res = await fetch("/api/stripe/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId: appId, reason: "Annulation par le passager", cancelledBy: "passenger" })
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Réservation annulée et remboursée avec succès.");
      } else {
        toast.error(`Erreur: ${data.error || "Impossible d'annuler"}`);
      }
    } catch (e) {
      toast.error("Erreur réseau lors de l'annulation.");
    }
  };

  const openChat = (app: Application) => {
    setActiveApp(app);
    setChatOpen(true);
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !user || !activeApp) return;
    const txt = newMessage;
    setNewMessage("");
    try {
      const uDoc = await getDoc(doc(db, "users", user.uid));
      await addDoc(collection(db, "messages"), {
        applicationId: activeApp.id,
        senderId: user.uid,
        senderPseudo: uDoc.data()?.pseudo || "Joueur",
        text: txt,
        createdAt: new Date().toISOString()
      });
    } catch(e) {
      alert("Erreur d'envoi");
    }
  };

  const submitNegotiation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeApp || negoPrice === "") return;
    try {
      // 1. Update Application document with new price
      await updateDoc(doc(db, "carpool_applications", activeApp.id), {
        negotiatedPrice: Number(negoPrice)
      });
      
      // 2. Send System message to Chat
      const uDoc = await getDoc(doc(db, "users", user.uid));
      await addDoc(collection(db, "messages"), {
        applicationId: activeApp.id,
        senderId: "system",
        senderPseudo: "Système",
        text: `💰 ${uDoc.data()?.pseudo || "Un joueur"} a proposé un nouveau prix : ${negoPrice}€`,
        isSystem: true,
        createdAt: new Date().toISOString()
      });
      
      setNegoOpen(false);
      setNegoPrice("");
      toast.success("Proposition de prix envoyée au conducteur !");
    } catch(e) {
      toast.error("Erreur lors de la négociation.");
    }
  };

  const handleNegotiationAction = async (appId: string, price: number, accept: boolean) => {
    if (!user) return;
    try {
      if (accept) {
        await updateDoc(doc(db, "carpool_applications", appId), {
          status: "accepted",
          agreedPrice: price,
          negotiatedPrice: null
        });
        await addDoc(collection(db, "messages"), {
          applicationId: appId,
          senderId: "system",
          senderPseudo: "Système",
          text: `✅ Le conducteur a accepté l'offre négociée de ${price}€ ! (Candidature acceptée)`,
          isSystem: true,
          createdAt: new Date().toISOString()
        });
        toast.success(`Offre de ${price}€ acceptée !`);
      } else {
        await updateDoc(doc(db, "carpool_applications", appId), {
          negotiatedPrice: null
        });
        await addDoc(collection(db, "messages"), {
          applicationId: appId,
          senderId: "system",
          senderPseudo: "Système",
          text: `❌ Le conducteur a refusé la contre-offre de ${price}€.`,
          isSystem: true,
          createdAt: new Date().toISOString()
        });
        toast.info("Contre-offre refusée.");
      }
    } catch(e) {
      toast.error("Erreur lors de la réponse à la négociation.");
    }
  };

  if (loading) return <div className="flex justify-center p-12"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div></div>;
  if (!user) return <div className="p-12 text-center text-lg mt-12 font-medium">Connecte-toi pour gérer tes trajets.</div>;

  return (
    <div className="w-full max-w-4xl flex flex-col gap-12 mt-8">
      <h1 className="text-3xl font-extrabold tracking-tight">Mes Trajets (Blablacar TCG)</h1>

      {/* SECTION CONDUCTEUR */}
      <section>
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">🚗 Trajets que j'organise</h2>
        {myCarpools.length === 0 ? (
          <p className="text-muted-foreground italic bg-muted/30 p-6 rounded-lg">Tu n'as proposé aucun trajet.</p>
        ) : (
          <div className="grid gap-6">
            {myCarpools.map(cp => {
              const cpApps = receivedApps.filter(a => a.carpoolId === cp.id);
              const acceptedCount = cpApps.filter(a => a.status === "accepted").length;
              
              return (
                <Card key={cp.id}>
                  <CardHeader className="pb-3 border-b bg-muted/10">
                    <CardTitle className="text-lg flex justify-between items-center">
                      <span>Départ de {cp.fromCity} le {cp.departureDate}</span>
                      {cp.price !== undefined && <span className="text-green-700 bg-green-100 px-2 py-1 rounded-md text-sm font-bold">{cp.price}€ / pl.</span>}
                    </CardTitle>
                    <p className="text-sm font-medium text-blue-600">
                      Places restantes : {cp.seats - acceptedCount} / {cp.seats}
                    </p>
                  </CardHeader>
                  <CardContent className="pt-4">
                    {cpApps.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Aucune demande pour l'instant.</p>
                    ) : (
                      <div className="space-y-3">
                        {cpApps.map(app => (
                          <div key={app.id} className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-3 border rounded-lg bg-card gap-3 sm:gap-0">
                            <div className="flex flex-col">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold">{app.passengerPseudo}</span>
                                <span className="text-xs text-muted-foreground">a demandé une place</span>
                              </div>
                              {app.negotiatedPrice && app.status === "pending" && (
                                <span className="text-xs font-bold text-orange-600 mt-1">💰 Offre négociée : {app.negotiatedPrice}€</span>
                              )}
                              {app.agreedPrice && (
                                <span className="text-xs font-bold text-green-700 mt-1">✅ Prix convenu : {app.agreedPrice}€</span>
                              )}
                            </div>
                            
                            <div className="flex flex-wrap items-center gap-2">
                              {(app.status === "pending" || app.status === "accepted") && (
                                <Button size="sm" variant="outline" className="border-blue-200 text-blue-600 hover:bg-blue-50" onClick={() => openChat(app)}>💬 Discuter</Button>
                              )}
                              
                              {app.status === "pending" && !app.negotiatedPrice && (
                                <>
                                  <Button size="sm" onClick={() => handleAppStatus(app.id, "accepted")} disabled={acceptedCount >= cp.seats}>Accepter</Button>
                                  <Button size="sm" variant="destructive" onClick={() => handleAppStatus(app.id, "rejected")}>Refuser</Button>
                                </>
                              )}

                              {app.status === "pending" && app.negotiatedPrice && (
                                <div className="flex gap-2">
                                  <Button size="sm" className="bg-orange-500 hover:bg-orange-600" onClick={() => handleNegotiationAction(app.id, app.negotiatedPrice!, true)} disabled={acceptedCount >= cp.seats}>Accepter l'Offre ({app.negotiatedPrice}€)</Button>
                                  <Button size="sm" variant="destructive" onClick={() => handleNegotiationAction(app.id, app.negotiatedPrice!, false)}>Refuser l'Offre</Button>
                                </div>
                              )}

                              {app.status === "accepted" && <span className="text-sm font-bold text-green-600 bg-green-100 px-3 py-1 rounded-full">Accepté ✅</span>}
                              {app.status === "rejected" && <span className="text-sm font-bold text-red-600 bg-red-100 px-3 py-1 rounded-full">Refusé ❌</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION PASSAGER */}
      <section>
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">🎒 Mes demandes de places</h2>
        {sentApps.length === 0 ? (
          <p className="text-muted-foreground italic bg-muted/30 p-6 rounded-lg">Tu n'as postulé à aucun trajet.</p>
        ) : (
          <div className="grid gap-4">
            {sentApps.map(app => {
              const cp = associatedCarpools[app.carpoolId];
              return (
                <Card key={app.id}>
                  <CardContent className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      {cp ? (
                        <>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold">Trajet depuis {cp.fromCity}</p>
                            {cp.price !== undefined && !app.agreedPrice && <span className="text-xs font-bold text-green-700 bg-green-100 px-1.5 py-0.5 rounded-sm">{cp.price}€</span>}
                          </div>
                          <p className="text-sm text-muted-foreground">Date : {cp.departureDate}</p>
                          {app.negotiatedPrice && (
                            <p className="text-xs font-bold text-orange-600 mt-1">💰 Ton offre négociée : {app.negotiatedPrice}€ (En attente...)</p>
                          )}
                          {app.agreedPrice && (
                            <p className="text-xs font-bold text-green-700 mt-1">✅ Prix convenu avec le conducteur : {app.agreedPrice}€</p>
                          )}
                        </>
                      ) : (
                        <p className="font-semibold text-muted-foreground">Trajet supprimé</p>
                      )}
                    </div>
                    
                    <div className="flex flex-wrap items-center gap-3">
                      {app.status === "pending" && <span className="text-sm font-bold text-orange-500 bg-orange-100 px-3 py-1 rounded-full">En attente ⏳</span>}
                      {app.status === "accepted" && <span className="text-sm font-bold text-green-600 bg-green-100 px-3 py-1 rounded-full">Accepté ✅</span>}
                      {app.status === "paid" && <span className="text-sm font-bold text-purple-600 bg-purple-100 px-3 py-1 rounded-full">Payé 💳</span>}
                      {app.status === "rejected" && <span className="text-sm font-bold text-red-600 bg-red-100 px-3 py-1 rounded-full">Refusé ❌</span>}
                      
                      {(app.status === "pending" || app.status === "accepted" || app.status === "paid") && (
                        <Button size="sm" variant="outline" className="border-blue-200 text-blue-600 hover:bg-blue-50" onClick={() => openChat(app)}>💬 Discuter</Button>
                      )}

                      {app.status === "accepted" && cp && (
                        <Button 
                          size="sm" 
                          className="bg-green-600 hover:bg-green-700 text-white font-bold" 
                          onClick={async () => {
                            try {
                              const res = await fetch("/api/stripe/checkout", {
                                method: "POST",
                                body: JSON.stringify({
                                  applicationId: app.id,
                                  carpoolId: cp.id,
                                  passengerId: user?.uid
                                }),
                              });
                              const data = await res.json();
                              if (data.url) window.location.href = data.url;
                              else toast.error(`Erreur: ${data.error || 'Erreur Stripe'}`);
                            } catch(e) {
                              toast.error("Erreur réseau lors de la redirection vers Stripe");
                            }
                          }}
                        >
                          💳 Payer ma place ({app.agreedPrice || cp.price}€)
                        </Button>
                      )}
                      
                      {(app.status === "accepted" || app.status === "paid") && cp && new Date(cp.departureDate) < new Date() && (
                        <Button size="sm" variant="default" className="bg-yellow-500 hover:bg-yellow-600 text-white" onClick={() => {
                          setReviewApp(app);
                          setReviewCarpool(cp);
                          setReviewOpen(true);
                        }}>⭐ Noter le conducteur</Button>
                      )}
                      
                      {(app.status === "pending" || app.status === "accepted" || app.status === "paid") && (
                        <Button size="sm" variant="outline" className="text-red-500 hover:text-red-600 border-red-200" onClick={() => cancelApplication(app.id)}>
                          Annuler {app.status === "paid" ? "et me faire rembourser" : ""}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Fenêtre de Chat */}
      <Dialog open={chatOpen} onOpenChange={setChatOpen}>
        <DialogContent className="max-w-md h-[500px] flex flex-col p-0">
          <DialogHeader className="p-4 border-b flex flex-row items-center justify-between">
            <div>
              <DialogTitle>Discussion Privée 💬</DialogTitle>
              {activeApp && associatedCarpools[activeApp.carpoolId] && (
                <p className="text-xs text-muted-foreground mt-1">
                  Prix initial : {associatedCarpools[activeApp.carpoolId].price}€ 
                  {activeApp.agreedPrice ? (
                    <span className="text-green-700 font-bold ml-2">| Prix Convenu : {activeApp.agreedPrice}€</span>
                  ) : activeApp.negotiatedPrice ? (
                    <span className="text-orange-600 font-bold ml-2">| Offre en cours : {activeApp.negotiatedPrice}€</span>
                  ) : null}
                </p>
              )}
            </div>
            
            {/* Bouton de négociation (n'ouvre l'input que si on clique) */}
            {!negoOpen && activeApp?.status === "pending" && !activeApp.agreedPrice && (
              <Button size="sm" variant="secondary" className="mr-6 font-bold" onClick={() => setNegoOpen(true)}>💰 Négocier</Button>
            )}
            {negoOpen && (
              <form onSubmit={submitNegotiation} className="flex gap-2 mr-6">
                <Input type="number" min="0" placeholder="€" className="w-16 h-8 text-sm" value={negoPrice} onChange={e => setNegoPrice(e.target.value !== "" ? Number(e.target.value) : "")} required />
                <Button size="sm" type="submit" className="h-8">OK</Button>
                <Button size="sm" variant="ghost" className="h-8" onClick={() => setNegoOpen(false)}>X</Button>
              </form>
            )}
          </DialogHeader>
          
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/20">
            {messages.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground italic mt-12">Aucun message pour le moment. Vous pouvez discuter avant même que la demande soit acceptée !</p>
            ) : (
              messages.map(m => {
                if (m.isSystem) {
                  return (
                    <div key={m.id} className="flex justify-center my-4">
                      <span className="text-xs font-bold text-orange-600 bg-orange-100 px-3 py-1 rounded-full border border-orange-200 shadow-sm">{m.text}</span>
                    </div>
                  );
                }
                const isMe = m.senderId === user?.uid;
                return (
                  <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    {!isMe && <span className="text-[10px] text-muted-foreground ml-1 mb-0.5">{m.senderPseudo}</span>}
                    <div className={`px-3 py-2 rounded-2xl max-w-[85%] text-sm ${isMe ? 'bg-blue-500 text-white rounded-br-sm shadow-sm' : 'bg-background border shadow-sm text-foreground rounded-bl-sm'}`}>
                      {m.text}
                    </div>
                  </div>
                )
              })
            )}
            <div ref={messagesEndRef} />
          </div>
          <div className="p-3 border-t bg-card">
            <form onSubmit={sendMessage} className="flex gap-2">
              <Input 
                placeholder="Écris un message..." 
                value={newMessage}
                onChange={e => setNewMessage(e.target.value)}
                className="flex-1"
              />
              <Button type="submit" disabled={!newMessage.trim()}>Envoyer</Button>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Noter le conducteur</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 pt-4">
            <p className="text-sm text-muted-foreground">
              Comment s'est passé ton trajet avec <span className="font-bold">{reviewCarpool?.driverPseudo}</span> ?
            </p>
            <div className="flex flex-col gap-2">
              <Label>Note (sur 5)</Label>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button key={star} onClick={() => setReviewRating(star)} className={`text-2xl ${reviewRating >= star ? 'text-yellow-500' : 'text-gray-300'}`}>
                    ★
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Commentaire</Label>
              <Input 
                placeholder="Super trajet, très sympa !" 
                value={reviewComment} 
                onChange={(e) => setReviewComment(e.target.value)} 
              />
            </div>
            <Button className="w-full" onClick={async () => {
              if (!user || !reviewApp || !reviewCarpool) return;
              try {
                const uDoc = await getDoc(doc(db, "users", user.uid));
                await addDoc(collection(db, "reviews"), {
                  targetUserId: reviewCarpool.driverId,
                  authorId: user.uid,
                  authorPseudo: uDoc.data()?.pseudo || "Anonyme",
                  eventId: reviewCarpool.eventId,
                  rating: reviewRating,
                  comment: reviewComment,
                  createdAt: new Date().toISOString()
                });
                toast.success("Avis envoyé avec succès ! Merci pour la communauté.");
                setReviewOpen(false);
              } catch (e) {
                toast.error("Erreur lors de l'envoi de l'avis.");
              }
            }}>
              Envoyer l'avis
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}
