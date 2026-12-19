const CATEGORY_RULES: [string, string[]][] = [
  ["Produce",        ["apple","banana","carrot","onion","garlic","tomato","lettuce","spinach","potato","pepper","celery","cucumber","lemon","lime","orange","berry","berries","mushroom","broccoli","zucchini","eggplant","avocado","kale","arugula","cabbage","corn","pea","asparagus","herb","basil","parsley","cilantro","mint","thyme","rosemary","sage","ginger","jalapeño","scallion","shallot","leek","fennel","radish","beet","turnip","squash","pumpkin"]],
  ["Meat & Seafood", ["chicken","beef","pork","lamb","turkey","salmon","shrimp","fish","tuna","steak","ground","bacon","sausage","ham","crab","lobster","scallop","clam","mussel","anchovy","prosciutto","pancetta","chorizo","duck","veal","bison"]],
  ["Dairy & Eggs",   ["milk","cheese","butter","egg","cream","yogurt","sour cream","heavy cream","half-and-half","parmesan","mozzarella","cheddar","ricotta","feta","brie","gouda","cream cheese","whipped cream","ghee","kefir","buttermilk"]],
  ["Bakery & Bread", ["bread","baguette","roll","bagel","muffin","croissant","tortilla","pita","naan","sourdough","rye","ciabatta","flour tortilla"]],
  ["Pantry",         ["flour","sugar","salt","pepper","oil","vinegar","pasta","rice","bread","broth","stock","sauce","can","beans","lentils","chickpea","oat","honey","maple syrup","vanilla","baking powder","baking soda","cornstarch","yeast","spice","seasoning","soy sauce","mustard","ketchup","mayo","mayonnaise","hot sauce","worcestershire","coconut milk","tomato paste","tomato sauce","diced tomato","olive","caper","pickle","jam","peanut butter","almond butter","tahini","curry","cumin","paprika","turmeric","oregano","cinnamon","nutmeg","chili powder","bay leaf","bouillon","miso","fish sauce"]],
  ["Frozen",         ["frozen","ice cream","gelato","sorbet"]],
  ["Beverages",      ["juice","sparkling water","soda","wine","beer","cider","coffee","tea","kombucha","lemonade","sports drink"]],
  ["Snacks",         ["chip","cracker","pretzel","popcorn","granola bar","trail mix","nut","almond","cashew","walnut","pecan","pistachio","peanut","sunflower seed","pumpkin seed"]],
];

export function inferCategory(itemName: string): string {
  const name = itemName.toLowerCase();
  for (const [category, keywords] of CATEGORY_RULES) {
    if (keywords.some((k) => name.includes(k))) return category;
  }
  return "Other";
}

