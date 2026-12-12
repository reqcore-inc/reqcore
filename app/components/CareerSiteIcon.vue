<script setup lang="ts">
import {
  Sparkles, Heart, Users, Globe, Shield, Zap, TrendingUp, Target, Lightbulb, Rocket, Award,
  Handshake, Leaf, Smile, Compass, Layers, Coffee, Home, Laptop, Plane, GraduationCap, PiggyBank,
  Clock, Sun, Baby, Dumbbell, Stethoscope, Gift, Calendar, MapPin, BookOpen, Bike,
} from 'lucide-vue-next'
import type { CareerIconName } from '~~/shared/career-site'

/** Maps the curated career-site icon names onto lucide components. */
const ICONS: Record<CareerIconName, unknown> = {
  'sparkles': Sparkles, 'heart': Heart, 'users': Users, 'globe': Globe, 'shield': Shield, 'zap': Zap,
  'trending-up': TrendingUp, 'target': Target, 'lightbulb': Lightbulb, 'rocket': Rocket, 'award': Award,
  'handshake': Handshake, 'leaf': Leaf, 'smile': Smile, 'compass': Compass, 'layers': Layers,
  'coffee': Coffee, 'home': Home, 'laptop': Laptop, 'plane': Plane, 'graduation-cap': GraduationCap,
  'piggy-bank': PiggyBank, 'clock': Clock, 'sun': Sun, 'baby': Baby, 'dumbbell': Dumbbell,
  'stethoscope': Stethoscope, 'gift': Gift, 'calendar': Calendar, 'map-pin': MapPin, 'book-open': BookOpen,
  'bike': Bike,
}

const props = defineProps<{ name: CareerIconName | string }>()
const component = computed(() => ICONS[props.name as CareerIconName] ?? Sparkles)
</script>

<template>
  <component :is="component" />
</template>
