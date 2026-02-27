/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  RefreshCw, 
  Download, 
  Search, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  FileText,
  ChevronRight,
  BookOpen,
  Building2,
  MapPin,
  HelpCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI } from "@google/genai";
import Markdown from 'react-markdown';
import { jsPDF } from 'jspdf';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { INDIAN_STATES, COMMON_UNION_EXAMS, COMMON_STATE_EXAMS, INDIAN_LANGUAGES } from './constants';

// Utility for tailwind classes
function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export default function App() {
  // Form States
  const [govType, setGovType] = useState('Union Government');
  const [selectedState, setSelectedState] = useState('Union Government');
  const [examTitle, setExamTitle] = useState('');
  const [language, setLanguage] = useState('English');
  const [qaMode, setQaMode] = useState('Questions & Answers');
  const [numQuestions, setNumQuestions] = useState(100);
  
  // UI States
  const [suggestions, setSuggestions] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [generatedContent, setGeneratedContent] = useState(null);
  const [guideContent, setGuideContent] = useState(null);
  const [activeTab, setActiveTab] = useState('Questions');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const suggestionsRef = useRef(null);

  // Handle Gov Type Change
  useEffect(() => {
    if (govType === 'Union Government') {
      setSelectedState('Union Government');
    } else {
      setSelectedState(INDIAN_STATES[0]);
    }
    setExamTitle('');
    setSuggestions([]);
  }, [govType]);

  // Handle Suggestions
  useEffect(() => {
    if (examTitle.length >= 4) {
      let pool = [];
      if (govType === 'Union Government') {
        pool = COMMON_UNION_EXAMS;
      } else {
        pool = COMMON_STATE_EXAMS[selectedState] || [];
      }
      
      const filtered = pool.filter(exam => 
        exam.toLowerCase().startsWith(examTitle.toLowerCase())
      );
      setSuggestions(filtered);
      setShowSuggestions(filtered.length > 0);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [examTitle, govType, selectedState]);

  // Close suggestions on click outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (suggestionsRef.current && !suggestionsRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleRefresh = () => {
    setGovType('Union Government');
    setSelectedState('Union Government');
    setExamTitle('');
    setLanguage('English');
    setQaMode('Questions & Answers');
    setNumQuestions(100);
    setGeneratedContent(null);
    setGuideContent(null);
    setActiveTab('Questions');
    setError(null);
    setSuggestions([]);
  };

  const validateExam = async (title, type, state) => {
    // Basic local check first
    let pool = [];
    if (type === 'Union Government') {
      pool = COMMON_UNION_EXAMS;
    } else {
      pool = COMMON_STATE_EXAMS[state] || [];
    }

    // If it's in our local common list, it's valid
    if (pool.some(e => e.toLowerCase() === title.toLowerCase())) return true;

    // Otherwise, use Gemini to validate if it's a real exam for that context
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `Is "${title}" a valid and real competitive or job-related exam conducted by the ${type}${type === 'State Governments' ? ` of ${state}` : ''} in India? Answer only "VALID" or "INVALID".`;
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
      });

      return response.text?.trim().toUpperCase() === 'VALID';
    } catch (e) {
      console.error("Validation error", e);
      return true; // Fallback to true if AI fails, to not block user
    }
  };

  const handleGenerate = async () => {
    setError(null);
    setGeneratedContent(null);
    setGuideContent(null);
    setActiveTab('Questions');

    // Basic Validation
    if (!examTitle.trim()) {
      setError("Exam Title is required.");
      return;
    }

    if (numQuestions < 10 || numQuestions > 500) {
      setError("Number of questions must be between 10 and 500.");
      return;
    }

    setIsGenerating(true);

    try {
      // Intelligent Validation
      const isValid = await validateExam(examTitle, govType, selectedState);
      if (!isValid) {
        setError("The entered Exam Title is invalid or does not exist. Please select a valid exam.");
        setIsGenerating(false);
        return;
      }

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      // 1. Generate Questions
      const questionsSystemInstruction = `You are a senior exam-content analyst specializing in Indian competitive exams. 
      Generate exactly ${numQuestions} interview questions for the exam: "${examTitle}" (${govType}${govType === 'State Governments' ? ` - ${selectedState}` : ''}).
      
      Language Requirement: The entire output (questions and answers) MUST be in ${language}.
      
      Rules:
      1. Generate exactly ${numQuestions} questions.
      2. Number them sequentially from 1 to ${numQuestions}.
      3. ${qaMode === 'Questions & Answers' ? 'Provide a clear, concise answer immediately below each question.' : 'Provide only the questions.'}
      4. Ensure questions are exam-relevant, accurate, and suitable for Indian competitive/job exams.
      5. Use Markdown formatting: Bold for questions, normal text for answers.
      6. Use headings for sections if appropriate (e.g., General Knowledge, Technical, HR).
      7. Ensure clean spacing and high readability.
      8. Do not include any introductory or concluding text. Start directly with Question 1.`;

      const questionsPromise = ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: "Generate the questions now.",
        config: {
          systemInstruction: questionsSystemInstruction,
        }
      });

      // 2. Generate Examination Guide with Search Grounding
      const guidePrompt = `Provide a comprehensive Examination Guide for "${examTitle}" (${govType}${govType === 'State Governments' ? ` of ${selectedState}` : ''}) in India. 
      
      Language Requirement: The entire guide MUST be in ${language}.
      
      Include the following sections:
      1. About this Examination: A brief overview.
      2. Exam Details: Structure, phases, etc.
      3. Pre Requisite (If Any).
      4. Eligibility Criteria: Detailed age limits and educational qualifications.
      5. Reservation criteria: As per latest government norms.
      6. Recommended Training and References: Provide this section in bullet points only.
      
      Use the latest available data from government portals and official notifications. Format with clear Markdown headings.`;

      const guidePromise = ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: guidePrompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });

      const [questionsResponse, guideResponse] = await Promise.all([questionsPromise, guidePromise]);

      if (questionsResponse.text) {
        setGeneratedContent(questionsResponse.text);
      } else {
        throw new Error("Failed to generate questions.");
      }

      if (guideResponse.text) {
        setGuideContent(guideResponse.text);
      }
    } catch (err) {
      setError(err.message || "An error occurred during generation.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPDF = () => {
    if (!generatedContent) return;

    const doc = new jsPDF();
    const margin = 20;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const maxLineWidth = pageWidth - (margin * 2);
    
    doc.setFontSize(18);
    doc.text(`Interview Q&A: ${examTitle}`, margin, 20);
    doc.setFontSize(10);
    doc.text(`Generated for: ${govType}${govType === 'State Governments' ? ` - ${selectedState}` : ''}`, margin, 28);
    doc.line(margin, 32, pageWidth - margin, 32);
    
    doc.setFontSize(11);
    let cursorY = 40;

    const lines = generatedContent.split('\n');
    
    lines.forEach(line => {
      if (!line.trim()) {
        cursorY += 5;
        return;
      }

      const splitLines = doc.splitTextToSize(line.replace(/\*\*/g, ''), maxLineWidth);
      
      splitLines.forEach((textLine) => {
        if (cursorY > pageHeight - margin) {
          doc.addPage();
          cursorY = margin;
        }
        doc.text(textLine, margin, cursorY);
        cursorY += 6;
      });
    });

    doc.save(`${examTitle.replace(/\s+/g, '_')}_Questions.pdf`);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#212529] font-sans selection:bg-indigo-100">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white border-b border-gray-200 shadow-sm px-4 py-3 sm:px-8 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 p-2 rounded-lg">
            <BookOpen className="text-white w-6 h-6" />
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-gray-900 leading-tight">
            Exam Interview Q&A <span className="hidden sm:inline text-gray-400 font-normal">| India</span>
          </h1>
        </div>
        <button 
          onClick={handleRefresh}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-full transition-all border border-gray-200"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-8 space-y-8">
        {/* Input Section */}
        <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Left Column: Gov Type & State */}
            <div className="space-y-6">
              <div className="space-y-3">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-500" />
                  Government Type
                </label>
                <div className="flex gap-4">
                  {['Union Government', 'State Governments'].map((type) => (
                    <label key={type} className={cn(
                      "flex-1 flex items-center justify-center gap-2 p-3 rounded-xl border-2 cursor-pointer transition-all",
                      govType === type 
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700 font-medium" 
                        : "border-gray-100 bg-gray-50 text-gray-500 hover:border-gray-200"
                    )}>
                      <input 
                        type="radio" 
                        name="govType" 
                        value={type} 
                        checked={govType === type}
                        onChange={(e) => setGovType(e.target.value)}
                        className="hidden"
                      />
                      {type === 'Union Government' ? 'Union' : 'State'}
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-indigo-500" />
                  State / Union Territory
                </label>
                <select 
                  value={selectedState}
                  onChange={(e) => setSelectedState(e.target.value)}
                  disabled={govType === 'Union Government'}
                  className="w-full p-3 rounded-xl border border-gray-200 bg-gray-50 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {govType === 'Union Government' ? (
                    <option value="Union Government">Union Government</option>
                  ) : (
                    INDIAN_STATES.map(state => (
                      <option key={state} value={state}>{state}</option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* Right Column: Exam Title & Mode */}
            <div className="space-y-6">
              <div className="space-y-3 relative" ref={suggestionsRef}>
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <Search className="w-4 h-4 text-indigo-500" />
                  Exam Title
                </label>
                <input 
                  type="text"
                  placeholder="e.g. UPSC Civil Services, SSC CGL..."
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  onFocus={() => examTitle.length >= 4 && suggestions.length > 0 && setShowSuggestions(true)}
                  className="w-full p-3 rounded-xl border border-gray-200 bg-gray-50 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                />
                
                {/* Suggestions Dropdown */}
                <AnimatePresence>
                  {showSuggestions && (
                    <motion.div 
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden"
                    >
                      {suggestions.map((s, idx) => (
                        <button
                          key={idx}
                          onClick={() => {
                            setExamTitle(s);
                            setShowSuggestions(false);
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-indigo-50 text-sm text-gray-700 flex items-center gap-2 transition-colors"
                        >
                          <ChevronRight className="w-3 h-3 text-indigo-400" />
                          {s}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-3">
                  <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-indigo-500" />
                    Language
                  </label>
                  <select 
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full p-3 rounded-xl border border-gray-200 bg-gray-50 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                  >
                    {INDIAN_LANGUAGES.map(lang => (
                      <option key={lang} value={lang}>{lang}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-3">
                  <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-indigo-500" />
                    Mode
                  </label>
                  <select 
                    value={qaMode}
                    onChange={(e) => setQaMode(e.target.value)}
                    className="w-full p-3 rounded-xl border border-gray-200 bg-gray-50 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                  >
                    <option value="Questions Only">Questions Only</option>
                    <option value="Questions & Answers">Q & A</option>
                  </select>
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-500" />
                  Number of Questions
                </label>
                <input 
                  type="number"
                  min="10"
                  max="500"
                  value={numQuestions}
                  onChange={(e) => setNumQuestions(parseInt(e.target.value) || 10)}
                  className="w-full p-3 rounded-xl border border-gray-200 bg-gray-50 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                />
              </div>
            </div>
          </div>

          <div className="pt-4">
            <button 
              onClick={handleGenerate}
              disabled={isGenerating}
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 rounded-xl shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-3 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Analyzing Exam Content...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  Generate Interview Questions
                </>
              )}
            </button>
          </div>
        </section>

        {/* Error Message */}
        <AnimatePresence>
          {error && (
            <motion.div 
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
              <div>
                <p className="font-semibold">Validation Error</p>
                <p className="text-sm">{error}</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Results Section */}
        <AnimatePresence>
          {(generatedContent || guideContent) && (
            <motion.section 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="flex bg-gray-100 p-1 rounded-xl">
                  <button
                    onClick={() => setActiveTab('Questions')}
                    className={cn(
                      "px-4 py-2 rounded-lg text-sm font-semibold transition-all",
                      activeTab === 'Questions' 
                        ? "bg-white text-indigo-600 shadow-sm" 
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    Generated Questions
                  </button>
                  <button
                    onClick={() => setActiveTab('Guide')}
                    className={cn(
                      "px-4 py-2 rounded-lg text-sm font-semibold transition-all",
                      activeTab === 'Guide' 
                        ? "bg-white text-indigo-600 shadow-sm" 
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    Examination Guide
                  </button>
                </div>
                
                {activeTab === 'Questions' && generatedContent && (
                  <button 
                    onClick={handleDownloadPDF}
                    className="flex items-center gap-2 px-6 py-2.5 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-xl shadow-md transition-all"
                  >
                    <Download className="w-4 h-4" />
                    Download PDF
                  </button>
                )}
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 prose prose-indigo max-w-none">
                <div className="markdown-body">
                  <Markdown>
                    {activeTab === 'Questions' ? generatedContent : guideContent}
                  </Markdown>
                </div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Loading State Placeholder */}
        {isGenerating && !generatedContent && (
          <div className="flex flex-col items-center justify-center py-20 space-y-4 text-gray-400">
            <Loader2 className="w-12 h-12 animate-spin text-indigo-500" />
            <p className="text-lg font-medium animate-pulse">Consulting recruitment boards and educational portals...</p>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="max-w-5xl mx-auto p-8 text-center text-gray-400 text-sm">
        <p>© 2026 Interview Question and Answer for Indian Competitive and Job-Related Exams</p>
        <p className="mt-1">Designed for aspirants across all Indian States and Union Territories</p>
      </footer>
    </div>
  );
}
