import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg'
import { colors } from '@/src/theme/tokens'

const HEX = 'M50 3 L90.7 26.5 V73.5 L50 97 L9.3 73.5 V26.5 Z'

/** The Thermal mark. */
export function Mark({ size = 72 }: { size?: number }) {
  return (
    <Svg aria-hidden height={size} viewBox="0 0 100 100" width={size}>
      <Defs>
        <RadialGradient cx="50" cy="50" gradientUnits="userSpaceOnUse" id="heat" r="50">
          <Stop offset="0" stopColor={colors.markCore} />
          <Stop offset="0.58" stopColor={colors.heat3} />
          <Stop offset="1" stopColor={colors.heat4} />
        </RadialGradient>
      </Defs>
      <Path d={HEX} fill="url(#heat)" stroke="url(#heat)" strokeLinejoin="round" strokeWidth="6" />
      <Circle cx="50" cy="50" fill={colors.surface} r="8.5" />
    </Svg>
  )
}

const W = 40.7 * 2
const ROW = 70.5

/** A small patch of glowing hexagons for the onboarding slides. Decorative. */
export function HexCluster({ variant }: { variant: 0 | 1 | 2 }) {
  const patches: [x: number, y: number, color: string][][] = [
    [
      [0, 1, colors.heat1],
      [1, 1, colors.heat3],
      [2, 1, colors.heat2],
      [0.5, 0, colors.heat2],
      [1.5, 0, colors.heat4],
      [0.5, 2, colors.heat0],
      [1.5, 2, colors.heat1],
    ],
    [
      [0.5, 0, colors.heat2],
      [1.5, 0, colors.heat3],
      [1, 1, colors.heat4],
    ],
    [[1, 1, colors.heat2]],
  ]
  return (
    <Svg aria-hidden height={230} viewBox="-10 -10 280 260" width="100%">
      {patches[variant]!.map(([x, y, color]) => (
        <Path
          d={HEX}
          fill={color}
          fillOpacity={0.85}
          key={`${x}:${y}`}
          stroke={color}
          strokeLinejoin="round"
          strokeWidth="5"
          transform={`translate(${x * (W + 8)} ${y * (ROW + 6)})`}
        />
      ))}
      {variant === 2 ? (
        <Circle cx={W + 58} cy={ROW + 56} fill={colors.surface} r="11" stroke={colors.heat3} strokeWidth="4" />
      ) : null}
      {variant === 1
        ? [
            [0.5, 0],
            [1.5, 0],
            [1, 1],
          ].map(([x, y]) => (
            <Circle
              cx={x! * (W + 8) + 50}
              cy={y! * (ROW + 6) + 50}
              fill={colors.surface}
              key={`${x}:${y}`}
              r="13"
              stroke={colors.seekerGold}
              strokeWidth="5"
            />
          ))
        : null}
    </Svg>
  )
}
