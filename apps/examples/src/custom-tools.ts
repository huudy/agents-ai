/**
 * Custom Tools Example
 *
 * This example demonstrates how to create custom tools
 * and use them with agents.
 *
 * Run with: bun run apps/examples/src/custom-tools.ts
 */

import { z } from 'zod'
import { createOpenAI } from '@agents/providers'
import { createReActAgent } from '@agents/agents'
import { createCalculatorTool } from '@agents/tools'
import type { ToolRegistration } from '@agents/core'

// Define a custom weather tool
const WeatherInputSchema = z.object({
  city: z.string().describe('City name'),
  units: z.enum(['celsius', 'fahrenheit']).optional().default('celsius'),
})

function createWeatherTool(): ToolRegistration {
  return {
    definition: {
      name: 'get_weather',
      description: 'Gets the current weather for a city. Returns temperature and conditions.',
      parameters: {
        type: 'object',
        properties: {
          city: {
            type: 'string',
            description: 'City name (e.g., "London", "New York")',
          },
          units: {
            type: 'string',
            enum: ['celsius', 'fahrenheit'],
            description: 'Temperature units (default: celsius)',
          },
        },
        required: ['city'],
      },
    },
    execute: async (args: Record<string, unknown>) => {
      const { city, units } = WeatherInputSchema.parse(args)

      // Simulated weather data (in real use, call an actual weather API)
      const weatherData: Record<string, { temp: number; condition: string }> = {
        london: { temp: 12, condition: 'cloudy' },
        'new york': { temp: 18, condition: 'sunny' },
        tokyo: { temp: 22, condition: 'partly cloudy' },
        sydney: { temp: 25, condition: 'sunny' },
        paris: { temp: 15, condition: 'rainy' },
      }

      const cityLower = city.toLowerCase()
      const weather = weatherData[cityLower]

      if (!weather) {
        return {
          success: false,
          error: `Weather data not available for ${city}`,
        }
      }

      const temp = units === 'fahrenheit' ? Math.round(weather.temp * 9 / 5 + 32) : weather.temp
      const unitSymbol = units === 'fahrenheit' ? '°F' : '°C'

      return {
        success: true,
        data: {
          city,
          temperature: `${temp}${unitSymbol}`,
          condition: weather.condition,
          units,
        },
      }
    },
  }
}

// Define a custom datetime tool
function createDateTimeTool(): ToolRegistration {
  return {
    definition: {
      name: 'get_datetime',
      description: 'Gets the current date and time in a specified timezone.',
      parameters: {
        type: 'object',
        properties: {
          timezone: {
            type: 'string',
            description: 'Timezone (e.g., "America/New_York", "Europe/London", "Asia/Tokyo")',
          },
          format: {
            type: 'string',
            enum: ['full', 'date', 'time'],
            description: 'Output format (default: full)',
          },
        },
        required: [],
      },
    },
    execute: async (args: Record<string, unknown>) => {
      const timezone = (args['timezone'] as string) || 'UTC'
      const format = (args['format'] as string) || 'full'

      try {
        const now = new Date()
        const options: Intl.DateTimeFormatOptions = {
          timeZone: timezone,
          ...(format === 'full' || format === 'date'
            ? { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }
            : {}),
          ...(format === 'full' || format === 'time'
            ? { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }
            : {}),
        }

        const formatted = now.toLocaleString('en-US', options)

        return {
          success: true,
          data: {
            datetime: formatted,
            timezone,
            timestamp: now.toISOString(),
          },
        }
      } catch (error) {
        return {
          success: false,
          error: `Invalid timezone: ${timezone}`,
        }
      }
    },
  }
}

async function main() {
  console.log('Custom Tools Example\n')

  // Create provider
  const provider = createOpenAI({
    model: 'gpt-4-turbo-preview',
  })

  // Create custom tools
  const tools = [
    createCalculatorTool({ verbose: true }),
    createWeatherTool(),
    createDateTimeTool(),
  ]

  // Create agent with custom tools
  const agent = createReActAgent(provider, tools, {
    name: 'custom-tools-agent',
    verbose: true,
    systemPrompt: 'You help users with weather information, time queries, and calculations.',
  })

  // Test the custom tools
  const tasks = [
    "What's the weather like in Tokyo right now?",
    "What time is it in New York and London?",
    "If it's 22°C in Tokyo and 18°C in New York, what's the average temperature in Fahrenheit?",
  ]

  for (const task of tasks) {
    console.log(`\n--- Task: ${task} ---`)
    const result = await agent.run(task)
    console.log(`Answer: ${result.answer}`)
  }
}

main().catch(console.error)
