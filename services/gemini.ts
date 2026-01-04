import { GoogleGenAI, Type, Schema } from "@google/genai";
import { AuditResult } from '../types';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const auditSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    pass: {
      type: Type.BOOLEAN,
      description: "Whether the ad creative passed all audit checks.",
    },
    violations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "A list of specific guideline violations found in the image.",
    },
    corrective_instruction: {
      type: Type.STRING,
      description: "A detailed prompt describing how to fix the violations to be compliant.",
    },
  },
  required: ["pass", "violations", "corrective_instruction"],
};

export const auditCreative = async (base64Image: string, guidelines: string): Promise<AuditResult> => {
  try {
    const systemInstruction = `You are the "AdCheck AI Auditor." Your goal is to ensure 100% adherence to retailer-specific creative guidelines.
    
    CONTEXT & TOOLS:
    - You are provided with an image of an advertisement and a set of text guidelines.
    - You must perform a "Visual & Semantic Audit" of the generated image.

    AUDIT CHECKLIST (Mandatory Reference):
    1. Logo Integrity: Is the product logo fully visible? Is any background element overlapping it?
    2. Text Compliance: Does the text use the brand's specific colors (if mentioned)? Is the contrast ratio good?
    3. Product Truth: Has the product packshot been altered? (Reject if warped).
    4. Safety: Ensure no offensive or competitive brand elements.
    5. Specific Guidelines: Adhere strictly to the custom guidelines provided by the user.

    OUTPUT:
    Return a strictly structured JSON object.
    If the ad fails, provide a specific "corrective_instruction" that could be used by a Creator Agent to fix the image.
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: 'image/png', // Assumes PNG/JPEG, Gemini handles standard image types well
              data: base64Image.replace(/^data:image\/\w+;base64,/, ''),
            },
          },
          {
            text: `Here are the Retailer Guidelines:\n${guidelines}\n\nAudit this ad creative against the guidelines above.`,
          },
        ],
      },
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: auditSchema,
      },
    });

    if (response.text) {
      return JSON.parse(response.text) as AuditResult;
    }
    throw new Error("No response text received from Gemini.");
  } catch (error) {
    console.error("Audit failed:", error);
    throw error;
  }
};

export const fixCreative = async (base64Image: string, instruction: string): Promise<string> => {
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'image/png',
              data: base64Image.replace(/^data:image\/\w+;base64,/, ''),
            },
          },
          {
            text: `Edit this image to comply with the following instruction: ${instruction}. Maintain the high quality and style of the original where possible.`,
          },
        ],
      },
    });

    // Extract the image from the response
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    
    throw new Error("No image generated in the response.");
  } catch (error) {
    console.error("Fix creative failed:", error);
    throw error;
  }
};
