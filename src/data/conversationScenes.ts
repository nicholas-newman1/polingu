import LocalCafe from '@mui/icons-material/LocalCafe';
import Restaurant from '@mui/icons-material/Restaurant';
import Checkroom from '@mui/icons-material/Checkroom';
import Train from '@mui/icons-material/Train';
import MedicalServices from '@mui/icons-material/MedicalServices';
import Weekend from '@mui/icons-material/Weekend';
import WavingHand from '@mui/icons-material/WavingHand';
import Phone from '@mui/icons-material/Phone';
import type { Partner } from '../types/conversation';

export interface Situation {
  title: string;
  /** Who the learner talks to. */
  partnerName: string;
  partner: Partner;
  /** The situation as the partner is told it: `you` is the partner. */
  scene: string;
}

interface ConversationScene extends Situation {
  id: string;
  icon: typeof LocalCafe;
  description: string;
}

export const CONVERSATION_SCENES: ConversationScene[] = [
  {
    id: 'cafe',
    icon: LocalCafe,
    title: 'At a café',
    description: 'Order something to drink and eat',
    partnerName: 'Barista',
    partner: 'woman',
    scene:
      'The learner is at the counter of a small café and wants something to drink and eat. You work behind the counter. You are polite and formal, as with any customer.',
  },
  {
    id: 'restaurant',
    icon: Restaurant,
    title: 'At a restaurant',
    description: 'Ask about the menu, order and pay',
    partnerName: 'Waiter',
    partner: 'man',
    scene:
      'The learner is having dinner in a Polish restaurant. You are their waiter, and help with the menu, recommendations, special requests and the bill. You are polite and formal.',
  },
  {
    id: 'clothes',
    icon: Checkroom,
    title: 'Buying clothes',
    description: 'Sizes, colours and trying things on',
    partnerName: 'Shop assistant',
    partner: 'woman',
    scene:
      'The learner is in a clothes shop, looking for something to wear. You work there, and help with sizes, colours, trying things on and paying. You are polite and formal.',
  },
  {
    id: 'station',
    icon: Train,
    title: 'At the train station',
    description: 'Buy a ticket and find your platform',
    partnerName: 'Ticket clerk',
    partner: 'man',
    scene:
      'The learner is at a railway station and needs a train ticket and directions to the platform. You sell tickets at the counter. You are polite and formal.',
  },
  {
    id: 'doctor',
    icon: MedicalServices,
    title: "At the doctor's",
    description: "Say what's wrong and since when",
    partnerName: 'Doctor',
    partner: 'woman',
    scene:
      "The learner feels unwell and has come to the doctor's. You are the doctor: ask what is wrong, since when, and what they have tried, then give simple advice. You are polite and formal.",
  },
  {
    id: 'weekend',
    icon: Weekend,
    title: 'Catching up with a friend',
    description: 'Talk about your weekend and your plans',
    partnerName: 'Friend',
    partner: 'man',
    scene:
      'You and the learner are friends, chatting on a Monday about what you both did at the weekend and what you plan for the next one. You say ty to each other.',
  },
  {
    id: 'neighbour',
    icon: WavingHand,
    title: 'Meeting a neighbour',
    description: 'Introduce yourself and make small talk',
    partnerName: 'Neighbour',
    partner: 'woman',
    scene:
      'The learner has just moved into your building, and you meet on the stairs for the first time. You are friendly and curious: where they are from, what they do, how they like it here.',
  },
  {
    id: 'phone',
    icon: Phone,
    title: 'Booking by phone',
    description: "Make an appointment at the hairdresser's",
    partnerName: 'Receptionist',
    partner: 'man',
    scene:
      "The learner is phoning a hairdresser's to book an appointment. You answer the phone there: find out what they want, agree on a day and time, take their name. You are polite and formal.",
  },
];

/** Keeps a learner's own topic, with the words around it below, within what the server takes. */
export const MAX_TOPIC_LENGTH = 200;

/** A situation for something the learner wants to practise, in their own words. */
export function situationFor(topic: string): Situation {
  return {
    title: topic,
    partnerName: 'Your partner',
    partner: Math.random() < 0.5 ? 'woman' : 'man',
    // Nothing else tells the learner which situation it is.
    scene: `The learner wants to practise this: "${topic}". Choose an everyday situation where it comes up naturally, one that is obvious from the first thing the other person would really say, and play that person.`,
  };
}
